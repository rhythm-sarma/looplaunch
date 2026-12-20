import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import type { GenerationConfig } from "@google/generative-ai";
import { FALLBACK_MODEL, MAIN_MODEL, NoAnswerError, SKIP_MAIN_MS, isBusyError, mainTimeoutMs, modelWithFallback, resetFallbackState } from "../model-fallback";

const BUSY = new Error(
  "[GoogleGenerativeAI Error]: Error fetching from https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent: [503 Service Unavailable] This model is currently experiencing high demand. Spikes in demand are usually temporary. Please try again later."
);

type Behaviour = Error | "hang" | "answer";

/**
 * A stand-in for the Gemini client: each model answers with its name, throws what it's told
 * to, or (for "hang") never answers until its request is aborted. A list is one behaviour per
 * call, the last one repeating.
 */
function fakeClient(throws: Partial<Record<string, Behaviour | Behaviour[]>> = {}) {
  const calls: string[] = [];
  const aborted: string[] = [];
  const configs: Record<string, GenerationConfig | undefined> = {};
  const client = {
    getGenerativeModel({ model, generationConfig }: { model: string; generationConfig?: GenerationConfig }) {
      configs[model] = generationConfig;
      return {
        async generateContent(_request: unknown, options?: { signal?: AbortSignal }) {
          calls.push(model);
          const told = throws[model];
          const err = Array.isArray(told) ? told[Math.min(calls.filter((c) => c === model).length, told.length) - 1] : told;
          if (err === "hang") {
            await new Promise((_, reject) =>
              options?.signal?.addEventListener("abort", () => {
                aborted.push(model);
                reject(new Error("Request aborted when fetching"));
              })
            );
          }
          if (err instanceof Error) throw err;
          return { response: { text: () => model } };
        },
      };
    },
  };
  return { client: client as unknown as Parameters<typeof modelWithFallback>[0], calls, aborted, configs };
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

  test("while the fallback is slow, flash-lite gets more tries; its answer wins and ends the rest period", async () => {
    const { client, calls, aborted } = fakeClient({ [MAIN_MODEL]: [BUSY, BUSY, "answer"], [FALLBACK_MODEL]: "hang" });
    const model = modelWithFallback(client, { maxOutputTokens: 500 }, { now: () => 7_000_000, mainAgainMs: [5, 10] });
    assert.equal(await ask(model), MAIN_MODEL);
    assert.deepEqual(calls, [MAIN_MODEL, FALLBACK_MODEL, MAIN_MODEL, MAIN_MODEL]);
    assert.deepEqual(aborted, [FALLBACK_MODEL]);
    // Back to flash-lite first, without waiting out the five minutes.
    await ask(model);
    assert.deepEqual(calls.slice(4), [MAIN_MODEL]);
  });

  test("the fallback's answer wins when it comes first, and no more tries follow", async () => {
    const { client, calls } = fakeClient({ [MAIN_MODEL]: BUSY });
    assert.equal(await ask(modelWithFallback(client, {}, { mainAgainMs: [15] })), FALLBACK_MODEL);
    await new Promise((r) => setTimeout(r, 60));
    assert.deepEqual(calls, [MAIN_MODEL, FALLBACK_MODEL]);
  });

  test("when neither answers in time it says so, and stops both", async () => {
    const { client, calls, aborted } = fakeClient({ [MAIN_MODEL]: [BUSY, "hang"], [FALLBACK_MODEL]: "hang" });
    await assert.rejects(ask(modelWithFallback(client, {}, { fallbackTimeoutMs: 60, mainAgainMs: [10] })), NoAnswerError);
    assert.deepEqual(calls, [MAIN_MODEL, FALLBACK_MODEL, MAIN_MODEL]);
    assert.deepEqual([...aborted].sort(), [FALLBACK_MODEL, MAIN_MODEL].sort());
  });

  test("a later try of flash-lite that fails for another reason leaves it to the fallback", async () => {
    const { client, calls } = fakeClient({ [MAIN_MODEL]: [BUSY, new Error("[400 Bad Request] Invalid JSON payload")], [FALLBACK_MODEL]: "hang" });
    await assert.rejects(ask(modelWithFallback(client, {}, { fallbackTimeoutMs: 80, mainAgainMs: [5] })), NoAnswerError);
    assert.deepEqual(calls, [MAIN_MODEL, FALLBACK_MODEL, MAIN_MODEL]);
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
