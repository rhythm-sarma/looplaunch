import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createOptimisticSaves } from "../optimistic";

const tick = () => new Promise((r) => setTimeout(r, 1));

/** Ticking days off, with a server whose answers the test decides. */
function days(answers: ("ok" | "fail")[]) {
  const saves = createOptimisticSaves();
  let screen: number[] = [];
  let server: number[] = [];
  let busy = 0;
  let most = 0;
  const toggle = (day: number, done: boolean) =>
    saves.change<number[]>({
      key: "days",
      current: screen,
      apply: (list) => (done ? [...new Set([...list, day])].sort() : list.filter((d) => d !== day)),
      save: async (next) => {
        most = Math.max(most, ++busy);
        await tick();
        busy--;
        if (answers.shift() === "fail") throw new Error("offline");
        server = next;
      },
      show: (list) => {
        screen = list;
      },
    });
  return { toggle, screen: () => screen, server: () => server, most: () => most };
}

describe("optimistic saves", () => {
  test("the screen changes before the server answers, and the saves go one at a time in order", async () => {
    const d = days(["ok", "ok", "ok"]);
    const all = Promise.all([d.toggle(0, true), d.toggle(1, true), d.toggle(0, false)]);
    assert.deepEqual(d.screen(), [1]);
    assert.deepEqual(d.server(), []);
    await all;
    assert.deepEqual(d.server(), [1]);
    assert.deepEqual(d.screen(), [1]);
    assert.equal(d.most(), 1);
  });

  test("a failed save is taken back on its own; what came after it stays", async () => {
    const d = days(["ok", "fail", "ok"]);
    const results = await Promise.allSettled([d.toggle(0, true), d.toggle(1, true), d.toggle(2, true)]);
    assert.deepEqual(results.map((r) => r.status), ["fulfilled", "rejected", "fulfilled"]);
    assert.deepEqual(d.screen(), [0, 2]);
    assert.deepEqual(d.server(), [0, 2], "the screen and the server agree");
  });

  test("works again after a failure", async () => {
    const d = days(["fail", "ok"]);
    await assert.rejects(d.toggle(3, true));
    assert.deepEqual(d.screen(), []);
    await d.toggle(3, true);
    assert.deepEqual([d.screen(), d.server()], [[3], [3]]);
  });
});
