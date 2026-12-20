/**
 * Light or dark. Dark is what Loop Launch has always been, so it's the default; light is a choice,
 * kept in this browser only. The colours themselves are in globals.css.
 */

export type Theme = "dark" | "light";

const KEY = "theme";
/** The browser's own bar on phones: the same as the page behind it. */
const BAR: Record<Theme, string> = { dark: "#000000", light: "#F5F5F7" };

/** Runs in <head> before anything is painted, so a light page never flashes dark first. */
export const THEME_SCRIPT = `(function(){try{if(localStorage.getItem("${KEY}")==="light")document.documentElement.setAttribute("data-theme","light")}catch(e){}})()`;

const listeners = new Set<() => void>();

export const getTheme = (): Theme => (document.documentElement.dataset.theme === "light" ? "light" : "dark");

export function paintBrowserBar() {
  // The public site keeps its dark look whatever was chosen in the app
  const theme = document.querySelector("[data-always-dark]") ? "dark" : getTheme();
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", BAR[theme]);
}

function apply(theme: Theme) {
  document.documentElement.dataset.theme = theme;
  paintBrowserBar();
  listeners.forEach((l) => l());
}

/** For useSyncExternalStore. Another tab's choice is followed too. */
export function subscribeTheme(listener: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) apply((wanted = e.newValue === "light" ? "light" : "dark"));
  };
  listeners.add(listener);
  window.addEventListener("storage", onStorage);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", onStorage);
  };
}

let running: ViewTransition | null = null;
/** What was last asked for. The page itself changes a moment later, so a quick second press goes by this. */
let wanted: Theme | null = null;

/** The other theme. Its look opens as a circle from `from` (the button), in the page's own coordinates. */
export function switchTheme(from: { x: number; y: number }) {
  wanted = (wanted ?? getTheme()) === "light" ? "dark" : "light";
  try {
    localStorage.setItem(KEY, wanted);
  } catch {
    // Storage can be blocked: the choice then lasts until the page is reloaded
  }
  const root = document.documentElement;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return apply(wanted);

  if (!document.startViewTransition) {
    root.setAttribute("data-theme-fading", "");
    apply(wanted);
    window.setTimeout(() => root.removeAttribute("data-theme-fading"), 400);
    return;
  }

  // Pressed again before the last change ended: that one hurries, then the next follows. Never
  // skipTransition() here, and never a second one on top: cutting one short can freeze the tab (Chrome 159).
  if (running) return hurry();
  open(wanted, from);
}

const hurry = () =>
  document
    .getAnimations()
    .filter((a) => (a.effect as KeyframeEffect | null)?.pseudoElement?.startsWith("::view-transition"))
    .forEach((a) => a.updatePlaybackRate(4));

function open(theme: Theme, from: { x: number; y: number }) {
  const root = document.documentElement;
  root.setAttribute("data-theme-moving", "");
  const change = document.startViewTransition(() => apply(theme));
  running = change;

  // Meanwhile the browser shows pictures of the page, which can't be pressed. A press where the button
  // is still counts.
  const again = (e: MouseEvent) => {
    if (e.target === root && Math.hypot(e.clientX - from.x, e.clientY - from.y) <= 22) switchTheme(from);
  };
  root.addEventListener("click", again);

  change.ready
    .then(() => {
      const reach = Math.hypot(Math.max(from.x, window.innerWidth - from.x), Math.max(from.y, window.innerHeight - from.y));
      root.animate(
        { clipPath: [`circle(0px at ${from.x}px ${from.y}px)`, `circle(${reach}px at ${from.x}px ${from.y}px)`] },
        { duration: 700, easing: "cubic-bezier(0.65, 0, 0.35, 1)", pseudoElement: "::view-transition-new(root)" },
      );
      if (wanted !== theme) hurry();
    })
    .catch(() => {
      // Not shown (the tab was hidden, say): the new colours are already on
    });
  change.finished.finally(() => {
    root.removeEventListener("click", again);
    running = null;
    root.removeAttribute("data-theme-moving");
    if (wanted && wanted !== theme) open(wanted, from);
  });
}
