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

// Shared by every model made here, so one busy answer moves all of them over.
const state = globalThis as unknown as { __geminiMainBusyUntil?: number };

/** For tests: forget that the main model was busy. */
export function resetFallbackState(): void {
  state.__geminiMainBusyUntil = 0;
}

const seconds = (since: number) => `${((Date.now() - since) / 1000).toFixed(1)}s`;

/**
 * A model that answers with flash-lite, or with gemini-3.5-flash when flash-lite is busy or
 * too slow. Other errors (a bad request, a blocked prompt) are thrown as they are.
 */
export function modelWithFallback(
  client: Pick<GoogleGenerativeAI, "getGenerativeModel">,
  generationConfig: GenerationConfig,
  { now = Date.now, timeoutMs = mainTimeoutMs(generationConfig.maxOutputTokens) }: { now?: () => number; timeoutMs?: number } = {}
): TextModel {
  const main = client.getGenerativeModel({ model: MAIN_MODEL, generationConfig });
  const fallbackConfig = {
    ...generationConfig,
    ...(generationConfig.maxOutputTokens ? { maxOutputTokens: generationConfig.maxOutputTokens + FALLBACK_EXTRA_TOKENS } : {}),
    thinkingConfig: FALLBACK_THINKING,
  } as GenerationConfig;
  const fallback = client.getGenerativeModel({ model: FALLBACK_MODEL, generationConfig: fallbackConfig });

  return {
    async generateContent(request, options) {
      if (now() >= (state.__geminiMainBusyUntil ?? 0)) {
        const started = Date.now();
        const timer = new AbortController();
        const stop = setTimeout(() => timer.abort(), timeoutMs);
        try {
          return await main.generateContent(request, { ...options, signal: timer.signal });
        } catch (err) {
          const tooSlow = timer.signal.aborted;
          if (!tooSlow && !isBusyError(err)) throw err;
          state.__geminiMainBusyUntil = now() + SKIP_MAIN_MS;
          const why = tooSlow ? `no answer in ${seconds(started)}` : `busy, said so after ${seconds(started)}`;
          console.warn(`[Gemini] ${MAIN_MODEL}: ${why}; using ${FALLBACK_MODEL} for the next ${SKIP_MAIN_MS / 60_000} minutes`);
        } finally {
          clearTimeout(stop);
        }
      }
      const started = Date.now();
      const result = await fallback.generateContent(request, options);
      console.log(`[Gemini] ${FALLBACK_MODEL} answered in ${seconds(started)}`);
      return result;
    },
  };
}
