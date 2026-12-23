/**
 * "Notify me when the plan is ready" on the analysis wait screen (app/intelligence/page.tsx).
 *
 * - The choice is kept for the browser tab, one key per analysis (sessionStorage), so a reload or
 *   a remount during the wait doesn't forget it.
 * - While it's on and the tab is in the background, the page checks on the research every
 *   BACKGROUND_CHECK_MS from a tiny worker. Chrome slows a hidden page's own timers to once a
 *   minute after 5 minutes; a worker's timer keeps its pace.
 * - One notification per analysis (its tag), and clicking it brings the tab forward.
 *
 * A notification that never shows on a Mac, when the page did send it, is macOS: System
 * Settings > Notifications > Google Chrome > Allow notifications. A page can't see that setting
 * (2026-12-23: the founder's was off; macOS logged "authorizationStatus: Denied").
 */

/** How often the wait checks on the research while the tab is on screen */
export const ON_SCREEN_CHECK_MS = 1500;

/** How often it checks from a background tab once they've asked to be told: light on the server */
export const BACKGROUND_CHECK_MS = 5000;

type TabStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const keyFor = (sessionId: string) => `loop-launch:notify:${sessionId}`;

/** The tab's sessionStorage, or nothing where the browser refuses it (some private modes) */
export function tabStore(): TabStore | undefined {
  try {
    return window.sessionStorage;
  } catch {
    return undefined;
  }
}

/** Whether they asked, in this tab, to be told when this analysis's plan is ready */
export function notifyWanted(store: TabStore | undefined, sessionId: string | null): boolean {
  if (!store || !sessionId) return false;
  try {
    return store.getItem(keyFor(sessionId)) === "on";
  } catch {
    return false;
  }
}

export function rememberNotify(store: TabStore | undefined, sessionId: string | null, on: boolean): void {
  if (!store || !sessionId) return;
  try {
    if (on) store.setItem(keyFor(sessionId), "on");
    else store.removeItem(keyFor(sessionId));
  } catch {
    // Storage full or refused: the choice still lasts until a reload.
  }
}

/** One tag per analysis, so the browser shows its notification once, never twice */
export const readyTag = (sessionId: string) => `loop-launch-plan-${sessionId}`;

/**
 * What the end of the wait sends: a browser notification only when they asked and the tab is in
 * the background with notifications allowed; the toast on the page whenever they asked.
 */
export function readyMessages({
  asked,
  hidden,
  permission,
}: {
  asked: boolean;
  hidden: boolean;
  permission: NotificationPermission | "unsupported";
}): { notification: boolean; toast: boolean } {
  return { notification: asked && hidden && permission === "granted", toast: asked };
}

/**
 * Calls `onTick` every `ms` from a worker, so a background tab keeps the pace; plain setInterval
 * where a worker can't start. Returns the stop function.
 */
export function backgroundTicks(ms: number, onTick: () => void): () => void {
  let fallback: ReturnType<typeof setInterval> | undefined;
  let url: string | undefined;
  const startInterval = () => {
    fallback ??= setInterval(onTick, ms);
  };
  try {
    url = URL.createObjectURL(new Blob([`setInterval(() => postMessage(0), ${Number(ms)});`], { type: "text/javascript" }));
    const worker = new Worker(url);
    worker.onmessage = () => onTick();
    worker.onerror = () => {
      worker.terminate();
      startInterval();
    };
    return () => {
      worker.terminate();
      if (url) URL.revokeObjectURL(url);
      clearInterval(fallback);
    };
  } catch {
    if (url) URL.revokeObjectURL(url);
    startInterval();
    return () => clearInterval(fallback);
  }
}
