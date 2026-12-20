"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { ArrowRight } from "lucide-react";
import { LoopyMascot } from "@/components/loopy/LoopyMascot";
import { PRIMARY_INLINE, SECONDARY_INLINE } from "@/components/ui/fields";
import { useAuthUser } from "@/lib/auth/use-auth-user";
import { toast } from "@/lib/toast";
import { between, glide, layout, place, type Box, type Placement, type Screen } from "@/lib/tour/place";
import { markTourSeen, offerTour, tourAsked, tourSeen, type TourId } from "@/lib/tour/store";

export interface TourStep {
  id: string;
  /** CSS selector of the part to light up. Without one, the card sits in the middle. */
  target?: string;
  /** What matters is in the middle of the part, not at its start */
  middle?: boolean;
  title: string;
  text: string;
  /** Opens what the step is about (a tab, the menu). Steps without it are left out when their part isn't on the page. */
  enter?: () => void;
  leave?: () => void;
}

interface TourProps {
  id: TourId;
  steps: TourStep[];
  /** The page has everything it's going to show */
  ready: boolean;
  /** The last card's button */
  doneLabel: string;
  onDone?: () => void;
}

const GLIDE_MS = 560;
/** How long a part may take to appear after its tab opens, before the step is shown without it */
const FIND_MS = 2500;
const EASE_OUT = [0.22, 1, 0.36, 1] as const;

const noopSubscribe = () => () => {};
const find = (selector: string | undefined): HTMLElement | null => {
  if (!selector) return null;
  for (const el of document.querySelectorAll<HTMLElement>(selector)) if (el.getClientRects().length) return el;
  return null;
};
const boxOf = (el: HTMLElement): Box => {
  const r = el.getBoundingClientRect();
  return { x: r.x, y: r.y, w: r.width, h: r.height };
};
/** Stays put while the page scrolls: itself or something it's in is fixed, or stuck under the top bar */
const isFixed = (el: HTMLElement): boolean => {
  for (let x: HTMLElement | null = el; x; x = x.parentElement) {
    const { position } = getComputedStyle(x);
    if (position === "fixed" || position === "sticky") return true;
  }
  return false;
};

/**
 * Loopy shows a new person around: everything dims but one part of the page, with a card beside it that
 * says what it's for. The light glides from part to part, opening tabs as it goes. It runs by itself
 * the first time an account gets here, and again from "Take the tour" in the account menu.
 */
export function Tour({ id, steps, ready, doneLabel, onDone }: TourProps) {
  const user = useAuthUser();
  const isClient = useSyncExternalStore(noopSubscribe, () => true, () => false);
  /** The steps of the run on screen, by id: what they say can change under it (a tab opens), the list can't */
  const [run, setRun] = useState<string[] | null>(null);

  const stepsRef = useRef(steps);
  useEffect(() => {
    stepsRef.current = steps;
  });

  const begin = useCallback(() => setRun(stepsRef.current.filter((s) => !s.target || s.enter || find(s.target)).map((s) => s.id)), []);

  useEffect(() => {
    if (!ready) return;
    return offerTour(begin);
  }, [ready, begin]);

  // The first time, it starts by itself: once the page has settled and nothing else is open on it.
  const userId = user?.id;
  const userRef = useRef(user);
  useEffect(() => {
    userRef.current = user;
  });
  useEffect(() => {
    if (!ready || !userId) return;
    const wanted = tourAsked();
    if (!wanted && userRef.current && tourSeen(userRef.current, id)) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible" || document.querySelector("[role=dialog],[role=alertdialog]")) return;
      window.clearInterval(timer);
      begin();
    }, 900);
    return () => window.clearInterval(timer);
  }, [ready, userId, id, begin]);

  const seen = () => {
    if (user) markTourSeen(user, id);
  };

  if (!isClient) return null;
  return createPortal(
    <AnimatePresence>
      {run && (
        <Guide
          key="tour"
          ids={run}
          steps={steps}
          doneLabel={doneLabel}
          onStart={seen}
          onSkip={() => {
            seen();
            setRun(null);
            toast("Tour closed", { description: "Take it any time from your account menu.", tone: "info" });
          }}
          onDone={() => {
            seen();
            setRun(null);
            onDone?.();
          }}
        />
      )}
    </AnimatePresence>,
    document.body,
  );
}

function Guide({
  ids,
  steps,
  doneLabel,
  onStart,
  onSkip,
  onDone,
}: {
  ids: string[];
  steps: TourStep[];
  doneLabel: string;
  onStart: () => void;
  onSkip: () => void;
  onDone: () => void;
}) {
  const reduce = useReducedMotion();
  const [at, setAt] = useState(0);
  const [way, setWay] = useState(1);
  const step = steps.find((s) => s.id === ids[at]) ?? steps[0];
  const last = at === ids.length - 1;

  const root = useRef<HTMLDivElement>(null);
  const light = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLButtonElement>(null);
  /** Where the light and the card are drawn right now, so the next step sets off from there */
  const drawn = useRef<{ hole: Box; card: Box } | null>(null);

  const latest = useRef({ steps, reduce });
  useEffect(() => {
    latest.current = { steps, reduce };
  });

  const go = (to: number) => {
    if (to < 0) return;
    if (at === 0) onStart();
    if (to >= ids.length) return onDone();
    setWay(to > at ? 1 : -1);
    setAt(to);
  };

  // ─── One step: open what it needs, find its part, then follow that part on every frame ───
  const stepId = ids[at];
  useEffect(() => {
    const now = () => latest.current.steps.find((s) => s.id === stepId);
    const leave = now()?.leave;
    now()?.enter?.();

    const opened = performance.now();
    let el: HTMLElement | null = null;
    let fixed = false;
    let placed: (Placement & { key: string; since: number; down: number }) | null = null;
    /** How far down the page the part is, and since when it's been there: a tab's parts slide in as it opens */
    let rest = { down: 0, since: 0 };
    let from: { hole: Box; card: Box } | null = null;
    let raf = 0;

    const frame = (time: number) => {
      raf = requestAnimationFrame(frame);
      const c = card.current;
      const l = light.current;
      if (!c || !l) return;
      const want = now()?.target;
      if (want && !el?.isConnected) {
        el = find(want);
        fixed = el ? isFixed(el) : false;
        if (!el && time - opened < FIND_MS) return;
      }

      const size = { w: c.offsetWidth, h: c.offsetHeight };
      // The bars that stay put: the page's header, the plan's tabs (over what comes after them), the question bar
      const header = document.querySelector("header")?.getBoundingClientRect().height ?? 0;
      const tabs = document.querySelector<HTMLElement>("[data-tour-bar]");
      const under = tabs && el && tabs.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING && getComputedStyle(tabs).position === "sticky";
      const top = header + (under ? tabs.offsetHeight : 0);
      const bottom = document.querySelector<HTMLElement>("[data-tour-foot]")?.offsetHeight ?? 0;
      const screen: Screen = { w: document.documentElement.clientWidth, h: window.innerHeight, top, bottom };
      const box = el ? boxOf(el) : null;

      const down = box && !fixed ? box.y + window.scrollY : 0;
      if (Math.abs(down - rest.down) > 1) rest = { down, since: time };
      const moved = placed && time - rest.since > 120 && Math.abs(down - placed.down) > 3;

      // Placed once the part is found, and again if it (or the window) changes size or it comes to rest elsewhere
      const key = [box && Math.round(box.w / 24), box && Math.round(box.h / 24), size.h, screen.w, screen.h, top, bottom].join();
      if (!placed || placed.key !== key || moved) {
        const max = document.documentElement.scrollHeight - window.innerHeight;
        const next = box ? place(box, size, screen, window.scrollY, Math.max(0, max), fixed, now()?.middle) : { side: "center" as const, scrollTo: window.scrollY };
        if (Math.abs(next.scrollTo - window.scrollY) > 2) window.scrollTo({ top: next.scrollTo, behavior: latest.current.reduce ? "instant" : "smooth" });
        placed = { ...next, key, since: time, down };
        from = drawn.current;
      }

      // While the page scrolls to its place, the light heads for where the part will be when it gets there
      const toCome = !fixed && time - placed.since < 1400 ? placed.scrollTo - window.scrollY : 0;
      const spot = layout(box && { ...box, y: box.y - toCome }, placed.side, size, screen, fixed);
      const goal = { hole: spot.hole, card: { ...spot.card, ...size } };
      const p = from && !latest.current.reduce ? glide((time - placed.since) / GLIDE_MS) : 1;
      const shown = from ? { hole: between(from.hole, goal.hole, p), card: between(from.card, goal.card, p) } : goal;
      drawn.current = shown;

      l.style.transform = `translate3d(${shown.hole.x}px, ${shown.hole.y}px, 0)`;
      l.style.width = `${shown.hole.w}px`;
      l.style.height = `${shown.hole.h}px`;
      l.style.setProperty("--ring", shown.hole.w > 1 ? "2px" : "0px");
      c.style.transform = `translate3d(${shown.card.x}px, ${shown.card.y}px, 0)`;
      c.style.visibility = "visible";
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      leave?.();
    };
  }, [stepId]);

  // ─── The page underneath holds still, and the keyboard stays in the card ───
  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    keys.current = (e) => {
      if (e.key === "Escape") return onSkip();
      if (e.key === "ArrowRight") return go(at + 1);
      if (e.key === "ArrowLeft") return go(at - 1);
      if (["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End"].includes(e.key)) return e.preventDefault();
      if (e.key !== "Tab") return;
      const buttons = [...(card.current?.querySelectorAll<HTMLElement>("button") ?? [])];
      const i = buttons.indexOf(document.activeElement as HTMLElement);
      e.preventDefault();
      buttons[(i + (e.shiftKey ? -1 : 1) + buttons.length) % buttons.length]?.focus();
    };
  });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    main.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => keys.current(e);
    const still = (e: Event) => e.preventDefault();
    const el = root.current;
    window.addEventListener("keydown", onKey);
    el?.addEventListener("wheel", still, { passive: false });
    el?.addEventListener("touchmove", still, { passive: false });
    return () => {
      window.removeEventListener("keydown", onKey);
      el?.removeEventListener("wheel", still);
      el?.removeEventListener("touchmove", still);
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  return (
    <motion.div
      ref={root}
      data-tour-open=""
      className="fixed inset-0 z-[80] overflow-hidden"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.25 } }}
      exit={{ opacity: 0, transition: { duration: 0.18 } }}
    >
      {/* The light: an empty frame whose outside is the dark. Pressing the lit part goes on, as in a game. */}
      <div
        ref={light}
        onClick={() => go(at + 1)}
        className="absolute left-0 top-0 rounded-[16px] cursor-pointer outline-[length:var(--ring,0px)] outline-violet outline-solid [box-shadow:0_0_0_200vmax_var(--c-scrim)]"
        aria-hidden="true"
      />

      <div
        ref={card}
        role="dialog"
        aria-modal="true"
        aria-labelledby="tour-title"
        aria-describedby="tour-text"
        className="absolute left-0 top-0 w-[min(380px,calc(100vw-24px))] rounded-[16px] bg-surface border border-line p-5 max-[359px]:p-4"
        style={{ visibility: "hidden" }}
      >
        <div className="flex items-start gap-3.5">
          <LoopyMascot key={`loopy-${stepId}`} size={44} mood="cheer" />
          <motion.div
            key={`words-${stepId}`}
            className="min-w-0 flex-1 min-h-[104px] max-[359px]:min-h-[126px]"
            initial={reduce || at === 0 ? false : { opacity: 0, x: 14 * way }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.32, ease: EASE_OUT, delay: 0.06 }}
          >
            <h2 id="tour-title" className="text-[18px] leading-snug font-semibold text-ink text-balance">
              {step.title}
            </h2>
            <p id="tour-text" className="mt-1.5 text-[15px] leading-[1.55] text-soft text-pretty">
              {step.text}
            </p>
          </motion.div>
        </div>

        <div className="mt-3 flex items-center gap-3">
          <div className="flex-1 flex gap-1" aria-hidden="true">
            {ids.map((s, i) => (
              <span key={s} className="h-1 flex-1 rounded-full bg-hover-strong overflow-hidden">
                <span
                  className="block h-full rounded-full bg-violet origin-left transition-transform duration-300 ease-out motion-reduce:transition-none"
                  style={{ transform: `scaleX(${i <= at ? 1 : 0})` }}
                />
              </span>
            ))}
          </div>
          <p className="text-[13px] text-muted tabular-nums">
            {at + 1} of {ids.length}
          </p>
        </div>

        <div className="mt-4 flex items-center justify-between gap-2">
          {last ? (
            <span />
          ) : (
            <button
              type="button"
              onClick={onSkip}
              className="h-10 -ml-2 px-2 max-[359px]:-ml-1 max-[359px]:px-1 rounded-[8px] whitespace-nowrap text-[14px] font-medium text-soft hover:text-ink underline-offset-4 hover:underline cursor-pointer"
            >
              {at === 0 ? "Not now" : "Skip the tour"}
            </button>
          )}
          <span className="flex gap-2">
            {at > 0 && (
              <button type="button" onClick={() => go(at - 1)} className={SECONDARY_INLINE}>
                Back
              </button>
            )}
            <button ref={main} type="button" onClick={() => go(at + 1)} className={`group ${PRIMARY_INLINE}`}>
              {at === 0 ? "Show me around" : last ? doneLabel : "Next"}
              {!last && at > 0 && <ArrowRight className="w-4 h-4 transition-transform duration-200 group-hover:translate-x-0.5" aria-hidden="true" />}
            </button>
          </span>
        </div>
        <p className="sr-only" aria-live="polite">
          {at > 0 ? `${step.title}. ${step.text}` : ""}
        </p>
      </div>
    </motion.div>
  );
}
