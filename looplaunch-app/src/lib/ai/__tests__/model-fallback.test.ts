import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { GenerationConfig } from "@google/generative-ai";
import { FALLBACK_MODEL, MAIN_MODEL, SKIP_MAIN_MS, isBusyError, mainTimeoutMs, modelWithFallback, resetFallbackState } from "../model-fallback";

const BUSY = new Error(
  "[GoogleGenerativeAI Error]: Error fetching from https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent: [503 Service Unavailable] This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later."
);

/**
 * A stand-in for the Gemini client: each model answers with its name, throws what it's told
 * to, or (for "hang") never answers until its request is aborted.
 */
function fakeClient(throws: Partial<Record<string, Error | "hang">> = {}) {
  const calls: string[] = [];
  const configs: Record<string, GenerationConfig | undefined> = {};
  const client = {
    getGenerativeModel({ model, generationConfig }: { model: string; generationConfig?: GenerationConfig }) {
      configs[model] = generationConfig;
      return {
        async generateContent(_request: unknown, options?: { signal?: AbortSignal }) {
          calls.push(model);
          const err = throws[model];
          if (err === "hang") {
            await new Promise((_, reject) => options?.signal?.addEventListener("abort", () => reject(new Error("Request aborted when fetching"))));
          }
          if (err instanceof Error) throw err;
          return { response: { text: () => model } };
        },
      };
    },
  };
  return { client: client as unknown as Parameters<typeof modelWithFallback>[0], calls, configs };
}

const ask = async (model: ReturnType<typeof modelWithFallback>) => (await model.generateContent("hi")).response.text();

describe("modelWithFallback", () => {
  beforeEach(() => resetFallbackState());

  test("uses flash-lite while it answers", async () => {
    const { client, calls } = fakeClient();
    const model = modelWithFallback(client, { maxOutputTokens: 500 });
    assert.equal(await ask(model), MAIN_MODEL);
    assert.equal(await ask(model), MAIN_MODEL);
    assert.deepEqual(calls, [MAIN_MODEL, MAIN_MODEL]);
  });

  test("when flash-lite is busy, the same request goes to the fallback, and flash-lite rests for a while", async () => {
    const { client, calls } = fakeClient({ [MAIN_MODEL]: BUSY });
    let clock = 1_000_000;
    const model = modelWithFallback(client, { maxOutputTokens: 500 }, { now: () => clock });
    assert.equal(await ask(model), FALLBACK_MODEL);
    assert.deepEqual(calls, [MAIN_MODEL, FALLBACK_MODEL]);

    // Within the rest period: straight to the fallback, no wasted try.
    clock += SKIP_MAIN_MS - 1;
    assert.equal(await ask(model), FALLBACK_MODEL);
    assert.deepEqual(calls, [MAIN_MODEL, FALLBACK_MODEL, FALLBACK_MODEL]);

    // Afterwards flash-lite gets another chance.
    clock += 2;
    await ask(model);
    assert.equal(calls[3], MAIN_MODEL);
  });

  test("the rest period is shared by every model made here", async () => {
    const { client, calls } = fakeClient({ [MAIN_MODEL]: BUSY });
    const clock = () => 5_000_000;
    await ask(modelWithFallback(client, { maxOutputTokens: 500 }, { now: clock }));
    calls.length = 0;
    await ask(modelWithFallback(client, { maxOutputTokens: 4096 }, { now: clock }));
    assert.deepEqual(calls, [FALLBACK_MODEL]);
  });

  test("when flash-lite holds the request past its time limit, the fallback answers and flash-lite rests", async () => {
    const { client, calls } = fakeClient({ [MAIN_MODEL]: "hang" });
    const clock = () => 9_000_000;
    const started = Date.now();
    assert.equal(await ask(modelWithFallback(client, { maxOutputTokens: 500 }, { now: clock, timeoutMs: 30 })), FALLBACK_MODEL);
    assert.ok(Date.now() - started < 1000);
    assert.deepEqual(calls, [MAIN_MODEL, FALLBACK_MODEL]);
    await ask(modelWithFallback(client, { maxOutputTokens: 500 }, { now: clock }));
    assert.deepEqual(calls, [MAIN_MODEL, FALLBACK_MODEL, FALLBACK_MODEL]);
  });

  test("the time limit grows with the answer's length", () => {
    assert.equal(mainTimeoutMs(500), 17_000);
    assert.equal(mainTimeoutMs(4096), 31_384);
    assert.equal(mainTimeoutMs(6000), 39_000);
    assert.equal(mainTimeoutMs(), 31_384);
  });

  test("other errors are thrown as they are, without spending a fallback call", async () => {
    const bad = new Error("[400 Bad Request] Invalid JSON payload");
    const { client, calls } = fakeClient({ [MAIN_MODEL]: bad });
    await assert.rejects(ask(modelWithFallback(client, {})), bad);
    assert.deepEqual(calls, [MAIN_MODEL]);
  });

  test("if the fallback is busy too, its error reaches the caller (who retries)", async () => {
    const { client } = fakeClient({ [MAIN_MODEL]: BUSY, [FALLBACK_MODEL]: BUSY });
    await assert.rejects(ask(modelWithFallback(client, {})), BUSY);
  });

  test("the fallback thinks little and gets extra room, so short answers aren't cut off", () => {
    const { client, configs } = fakeClient();
    modelWithFallback(client, { maxOutputTokens: 500, temperature: 0.3, responseMimeType: "application/json" });
    assert.deepEqual(configs[MAIN_MODEL], { maxOutputTokens: 500, temperature: 0.3, responseMimeType: "application/json" });
    assert.deepEqual(configs[FALLBACK_MODEL], {
      maxOutputTokens: 1524,
      temperature: 0.3,
      responseMimeType: "application/json",
      thinkingConfig: { thinkingLevel: "minimal" },
    });
  });
});

describe("isBusyError", () => {
  test("knows Google's busy answers", () => {
    assert.equal(isBusyError(BUSY), true);
    assert.equal(isBusyError(new Error("[429 Too Many Requests] Resource has been exhausted")), true);
    assert.equal(isBusyError(new Error("RESOURCE_EXHAUSTED")), true);
    assert.equal(isBusyError(new Error("The model is overloaded. Please try again later.")), true);
  });

  test("and nothing else", () => {
    assert.equal(isBusyError(new Error("[400 Bad Request] Invalid argument")), false);
    assert.equal(isBusyError(new Error("[403 Forbidden] API key not valid")), false);
    assert.equal(isBusyError(new SyntaxError("Unexpected end of JSON input")), false);
  });
});
