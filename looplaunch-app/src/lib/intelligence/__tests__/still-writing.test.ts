import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { AI_BUSY, settleWithin, untilWritten } from "../still-writing";

const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });

describe("settleWithin", () => {
  test("gives the result when the run is done in time", async () => {
    assert.deepEqual(await settleWithin(Promise.resolve("scripts"), 50), { done: true, value: "scripts" });
  });

  test("stops waiting when it isn't, and the run carries on", async () => {
    let finish: (v: string) => void = () => {};
    const run = new Promise<string>((resolve) => (finish = resolve));
    assert.deepEqual(await settleWithin(run, 10), { done: false });
    finish("late scripts");
    assert.deepEqual(await settleWithin(run, 50), { done: true, value: "late scripts" });
  });

  test("a failed run still fails", async () => {
    await assert.rejects(settleWithin(Promise.reject(new Error("no")), 50), /no/);
  });
});

describe("untilWritten", () => {
  test("asks again while it's being written, passing on what the server said", async () => {
    const replies = [reply(202, { pending: true, run: "a1" }), reply(202, { pending: true, run: "a1" }), reply(200, { scripts: [1] })];
    const seen: unknown[] = [];
    const { ok, data } = await untilWritten(async (pending) => {
      seen.push(pending);
      return replies[seen.length - 1];
    });
    assert.equal(ok, true);
    assert.deepEqual(data, { scripts: [1] });
    assert.deepEqual(seen, [null, { pending: true, run: "a1" }, { pending: true, run: "a1" }]);
  });

  test("an error comes back with its words, after one request", async () => {
    let asked = 0;
    const { ok, data } = await untilWritten(async () => {
      asked++;
      return reply(503, { error: "Too busy." });
    });
    assert.equal(ok, false);
    assert.equal(data.error, "Too busy.");
    assert.equal(asked, 1);
  });

  test("gives up in the end", async () => {
    let clock = 0;
    await assert.rejects(
      untilWritten(async () => reply(202, { pending: true }), { giveUpAfterMs: 120_000, now: () => (clock += 60_000) }),
      new Error(AI_BUSY)
    );
  });
});
