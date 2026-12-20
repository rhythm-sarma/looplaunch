/**
 * Gemini models with a stand-in for Google's busy spells.
 *
 * Everything runs on gemini-3.5-flash-lite: cheap and quick. But Google sometimes turns it
 * away with 503 "high demand" for long stretches, and every flash-lite version at once
 * (seen 2026-11-25: Loopy couldn't write strategies on looplaunch.co). When that happens the
 * same request goes to gemini-3.5-flash, which costs more but still has room.
 *
 * Google can also hold a request for a minute before saying it's busy (62.7 s measured on a
 * 7-day strategy), and Cloudflare ends requests at 100 s. So flash-lite gets a time limit
 * that grows with the answer's length, and running over counts as busy. After either,
 * flash-lite is skipped for a few minutes, so requests don't each wait for a refusal first.
 *
 * On 2026-12-19 both were struggling at once: flash-lite refused after 1.2 s, and
 * gemini-3.5-flash took 163 s and 183 s to answer. So while a slow gemini-3.5-flash is
 * thinking, flash-lite is tried again now and then (a refusal comes back in a second), the
 * first answer wins, and gemini-3.5-flash has a time limit too.
 */

import type { GenerationConfig, GenerativeModel, GoogleGenerativeAI } from "@google/generative-ai";

export const MAIN_MODEL = "gemini-3.5-flash-lite";
export const FALLBACK_MODEL = "gemini-3.5-flash";

/** How long to send everything to the fallback after the main model was busy or too slow. */
export const SKIP_MAIN_MS = 5 * 60 * 1000;

/**
 * flash-lite's time limit: 15 s, plus 4 ms per token the answer may use (500 → 17 s,
 * 4096 → 31 s, 6000 → 39 s). That's several times what flash-lite needs when it's well.
 */
export function mainTimeoutMs(maxOutputTokens = 4096): number {
  return 15_000 + 4 * maxOutputTokens;
}

/**
 * While gemini-3.5-flash is still thinking, the waits before each new try of flash-lite; the
 * last one repeats. On a normal day gemini-3.5-flash answers in 8 to 16 s, so most requests
 * never get here, and the growing waits keep the extra tries few.
 */
export const MAIN_AGAIN_MS = [20_000, 20_000, 30_000];

/** gemini-3.5-flash's time limit. Beyond its slowest answer so far (183 s). */
export const FALLBACK_TIMEOUT_MS = 4 * 60 * 1000;

/**
 * gemini-3.5-flash thinks before answering by default, and that thinking comes out of
 * maxOutputTokens: on a 500-token cap it used 341, which can cut answers short. Measured on
 * a real 7-day strategy prompt: default thought 1,381 tokens (16 s), "low" 1,337 (14 s),
 * "minimal" none (8 s), all with valid JSON. flash-lite doesn't think either, so "minimal"
 * is the like-for-like stand-in; the extra room is a margin in case it ever does.
 * (The SDK's types predate thinkingConfig; it passes the setting through unchanged.)
 */
const FALLBACK_THINKING = { thinkingLevel: "minimal" };
const FALLBACK_EXTRA_TOKENS = 1024;

/** The one method the app calls. */
export type TextModel = Pick<GenerativeModel, "generateContent">;

/** Google's "too busy right now" answers: 503 high demand or overloaded, and 429. */
export function isBusyError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return /\b(503|429)\b|high demand|overloaded|RESOURCE_EXHAUSTED/i.test(msg);
}

/** Neither model answered within the time limit. */
export class NoAnswerError extends Error {
  constructor(after: string) {
    super(`${FALLBACK_MODEL} gave no answer in ${after}`);
    this.name = "NoAnswerError";
  }
}

// Shared by every model made here, so one busy answer moves all of them over.
const state = globalThis as unknown as { __geminiMainBusyUntil?: number };

/** For tests: forget that the main model was busy. */
export function resetFallbackState(): void {
  state.__geminiMainBusyUntil = 0;
}

const seconds = (since: number) => `${((Date.now() - since) / 1000).toFixed(1)}s`;

type Answer = Awaited<ReturnType<TextModel["generateContent"]>>;
type Request = Parameters<TextModel["generateContent"]>;

interface Options {
  now?: () => number;
  /** flash-lite's time limit */
  timeoutMs?: number;
  /** gemini-3.5-flash's time limit */
  fallbackTimeoutMs?: number;
  /** The waits before trying flash-lite again while gemini-3.5-flash is thinking */
  mainAgainMs?: number[];
}

/** One try of flash-lite: its answer, or why it was too busy. Other errors are thrown as they are. */
async function tryMain(main: TextModel, [request, options]: Request, timeoutMs: number, cancel?: AbortSignal): Promise<{ answer: Answer } | { busy: string }> {
  const started = Date.now();
  const timer = new AbortController();
  const abort = () => timer.abort();
  const limit = setTimeout(abort, timeoutMs);
  cancel?.addEventListener("abort", abort);
  try {
    return { answer: await main.generateContent(request, { ...options, signal: timer.signal }) };
  } catch (err) {
    if (timer.signal.aborted) return { busy: `no answer in ${seconds(started)}` };
    if (isBusyError(err)) return { busy: `busy, said so after ${seconds(started)}` };
    throw err;
  } finally {
    clearTimeout(limit);
    cancel?.removeEventListener("abort", abort);
  }
}

/** Resolves after the wait, or at once when cancelled. */
const pause = (ms: number, cancel: AbortSignal) =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      cancel.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    cancel.addEventListener("abort", done);
  });

/**
 * A model that answers with flash-lite, or with gemini-3.5-flash when flash-lite is busy or
 * too slow. While gemini-3.5-flash is thinking, flash-lite gets more tries, and the first
 * answer wins. Other errors (a bad request, a blocked prompt) are thrown as they are.
 */
export function modelWithFallback(
  client: Pick<GoogleGenerativeAI, "getGenerativeModel">,
  generationConfig: GenerationConfig,
  {
    now = Date.now,
    timeoutMs = mainTimeoutMs(generationConfig.maxOutputTokens),
    fallbackTimeoutMs = FALLBACK_TIMEOUT_MS,
    mainAgainMs = MAIN_AGAIN_MS,
  }: Options = {}
): TextModel {
  const main = client.getGenerativeModel({ model: MAIN_MODEL, generationConfig });
  const fallbackConfig = {
    ...generationConfig,
    ...(generationConfig.maxOutputTokens ? { maxOutputTokens: generationConfig.maxOutputTokens + FALLBACK_EXTRA_TOKENS } : {}),
    thinkingConfig: FALLBACK_THINKING,
  } as GenerationConfig;
  const fallback = client.getGenerativeModel({ model: FALLBACK_MODEL, generationConfig: fallbackConfig });

  /** Keeps trying flash-lite until it answers or the wait is over. Only ever resolves with an answer. */
  const mainAgain = async (call: Request, cancel: AbortSignal): Promise<Answer> => {
    for (let i = 0; !cancel.aborted; i++) {
      await pause(mainAgainMs[Math.min(i, mainAgainMs.length - 1)], cancel);
      if (cancel.aborted) break;
      const tried = await tryMain(main, call, timeoutMs, cancel).catch(() => null);
      if (!tried) break; // refused for another reason: leave it to gemini-3.5-flash
      if ("answer" in tried) return tried.answer;
    }
    return new Promise<never>(() => {});
  };

  return {
    async generateContent(request, options) {
      const call: Request = [request, options];
      if (now() >= (state.__geminiMainBusyUntil ?? 0)) {
        const tried = await tryMain(main, call, timeoutMs);
        if ("answer" in tried) return tried.answer;
        state.__geminiMainBusyUntil = now() + SKIP_MAIN_MS;
        console.warn(`[Gemini] ${MAIN_MODEL}: ${tried.busy}; using ${FALLBACK_MODEL} for the next ${SKIP_MAIN_MS / 60_000} minutes`);
      }

      const started = Date.now();
      const over = new AbortController();
      let tooSlow = false;
      const limit = setTimeout(() => {
        tooSlow = true;
        over.abort();
      }, fallbackTimeoutMs);
      try {
        const first = await Promise.race([
          fallback.generateContent(request, { ...options, signal: over.signal }).then((answer) => ({ from: FALLBACK_MODEL, answer })),
          mainAgain(call, over.signal).then((answer) => ({ from: MAIN_MODEL, answer })),
        ]);
        // flash-lite is back: everyone may use it again.
        if (first.from === MAIN_MODEL) state.__geminiMainBusyUntil = 0;
        console.log(`[Gemini] ${first.from} answered in ${seconds(started)}`);
        return first.answer;
      } catch (err) {
        if (tooSlow) throw new NoAnswerError(seconds(started));
        throw err;
      } finally {
        clearTimeout(limit);
        over.abort(); // drop whichever is still going
      }
    },
  };
}
