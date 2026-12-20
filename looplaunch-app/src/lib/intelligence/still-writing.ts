/**
 * Waiting for a slow AI answer without losing it.
 *
 * Google's AI sometimes takes minutes instead of seconds, and Cloudflare ends a request after
 * 100 s. So a route that writes something (scripts, captions, hooks, a profile score) starts the
 * run, waits for it a while, and if it isn't done answers 202 "still writing". The page asks
 * again and joins the same run, so nothing is paid for twice and a late answer still arrives.
 */

/** How long one request waits for a run. Well under Cloudflare's 100 s. */
export const ANSWER_WITHIN_MS = 60_000;

/** How long the page keeps asking before it gives up. Longer than any run can take. */
export const GIVE_UP_AFTER_MS = 9 * 60 * 1000;

export const AI_BUSY = "Google's AI is too busy right now. Please try again in a few minutes.";

/** The run's result if it's done in time; the run itself carries on either way. */
export async function settleWithin<T>(run: Promise<T>, ms = ANSWER_WITHIN_MS): Promise<{ done: true; value: T } | { done: false }> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      run.then((value) => ({ done: true as const, value })),
      new Promise<{ done: false }>((resolve) => {
        timer = setTimeout(() => resolve({ done: false }), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends a request, and while the server says it's still writing, asks again. `ask` gets the
 * server's last "still writing" reply, or null the first time.
 */
export async function untilWritten<T extends Record<string, unknown>>(
  ask: (pending: T | null) => Promise<Response>,
  { giveUpAfterMs = GIVE_UP_AFTER_MS, now = Date.now }: { giveUpAfterMs?: number; now?: () => number } = {}
): Promise<{ ok: boolean; data: T }> {
  const started = now();
  let pending: T | null = null;
  for (;;) {
    const res = await ask(pending);
    const data = (await res.json().catch(() => ({}))) as T;
    if (res.status !== 202) return { ok: res.ok, data };
    if (now() - started > giveUpAfterMs) throw new Error(AI_BUSY);
    pending = data;
  }
}
