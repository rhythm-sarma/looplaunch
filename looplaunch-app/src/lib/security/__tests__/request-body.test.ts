import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { readForm, readJson } from "../request-body";

const URL_ = "https://looplaunch.co/api/x";
const post = (body: BodyInit, headers?: Record<string, string>) => new Request(URL_, { method: "POST", body, headers });

/** An upload that never ends by itself, counting how much of it was taken. */
function endless() {
  const taken = { bytes: 0, cancelled: false };
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      taken.bytes += 64 * 1024;
      controller.enqueue(new Uint8Array(64 * 1024).fill(32));
    },
    cancel() {
      taken.cancelled = true;
    },
  });
  return { taken, request: new Request(URL_, { method: "POST", body, duplex: "half" } as RequestInit) };
}

describe("readJson", () => {
  test("reads the object, whatever letters it has", async () => {
    const sent = { firstName: "Priyā", brand: "चाय.com", run: { seed: 1, turns: [1, 2] } };
    assert.deepEqual(await readJson(post(JSON.stringify(sent))), sent);
  });

  test("anything that isn't an object is an empty one", async () => {
    for (const body of ["", "not json", "null", "3", '"text"', '{"a":']) assert.deepEqual(await readJson(post(body)), {}, body);
    assert.deepEqual(await readJson(new Request(URL_, { method: "POST" })), {});
  });

  test("stops reading at the limit instead of taking all of it in", async () => {
    const { request, taken } = endless();
    assert.deepEqual(await readJson(request), {});
    assert.ok(taken.cancelled);
    assert.ok(taken.bytes < 512 * 1024, `took ${taken.bytes} bytes`);
  });

  test("takes a new analysis with the longest pitch deck text", async () => {
    const pitchDeck = { text: "₹".repeat(20_000) };
    assert.deepEqual(await readJson(post(JSON.stringify({ website: "https://example.com", pitchDeck }))), { website: "https://example.com", pitchDeck });
  });
});

describe("readForm", () => {
  test("reads fields and files", async () => {
    const form = new FormData();
    form.set("sessionId", "s_1");
    form.set("file", new File([new Uint8Array([1, 2, 3])], "deck.pdf", { type: "application/pdf" }));
    const read = await readForm(post(form), 10_000);
    assert.equal(read.get("sessionId"), "s_1");
    const file = read.get("file") as File;
    assert.equal(file.name, "deck.pdf");
    assert.deepEqual([...new Uint8Array(await file.arrayBuffer())], [1, 2, 3]);
  });

  test("refuses one over the limit, or one that isn't a form", async () => {
    const { request, taken } = endless();
    await assert.rejects(readForm(request, 100_000));
    assert.ok(taken.cancelled);
    await assert.rejects(readForm(post("hello"), 100_000));
  });
});
