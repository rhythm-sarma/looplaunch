"use client";

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { AtSign, CircleAlert, Copy, ImagePlus, RotateCcw, Sparkles, UserRoundCheck, X } from "lucide-react";
import { PROFILE_PARTS, VISIBLE_CHARS, captionText } from "@/lib/intelligence/instagram";
import {
  mergeProfile,
  photoCrop,
  whereFrom,
  type InstagramProfile,
  type MergedProfile,
  type PhotoBox,
  type ScreenDetails,
} from "@/lib/intelligence/instagram-profile";
import type { HookOption, ProfileScore, ScoredProfile, ScriptCaption } from "@/lib/intelligence/types";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { LiquidHeart } from "@/components/ui/LiquidHeart";
import { Magnetic } from "@/components/ui/Magnetic";
import { MiniTick } from "@/components/ui/MiniTick";
import { ProgressButton, type ProgressState } from "@/components/ui/ProgressButton";
import { PRIMARY_INLINE, SECONDARY_INLINE } from "@/components/ui/fields";
import { toast } from "@/lib/toast";
import { SlowNote } from "./SlowNote";
import { display, sectionTitle } from "./display-font";
import { fade, LINE, MARK, TINT, type Tone } from "./plan-look";
import { EASE_OUT } from "./tabs";

const label = "text-[14px] font-semibold text-soft";

/** How a part of the profile is doing. The number is always beside it, so the colour never says it alone. */
const doing = (score: number, max: number): Tone => (score / max >= 0.75 ? "green" : score / max >= 0.45 ? "purple" : "red");

async function copyText(text: string, what: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`${what} copied`, { description: "Paste it straight into Instagram." });
    return true;
  } catch {
    toast("Couldn't copy", { description: "Your browser blocked the clipboard. Select the text and copy it instead.", tone: "error" });
    return false;
  }
}

// ─── The hook lab ───

/** What plan.ts swapHook names the opening a swap puts back in the list */
const EARLIER_HOOK = "The opening before";

/** Wide enough for a centred window; narrower, the picker is a sheet from the bottom. */
const WIDE = "(min-width: 640px)";
const watchWide = (change: () => void) => {
  const query = window.matchMedia(WIDE);
  query.addEventListener("change", change);
  return () => query.removeEventListener("change", change);
};
const noWatch = () => () => {};

/** "Try other hooks", inside a script's "First 3 seconds" box: opens the hook picker. */
export function HookLab({
  options,
  current,
  onLoad,
  onUse,
}: {
  options?: HookOption[];
  /** The script's opening now, shown first in the picker as "Your hook now" */
  current?: { hook: string; onScreenText?: string };
  /** Writes the options (once) */
  onLoad: () => Promise<unknown>;
  onUse: (index: number) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const opener = useRef<HTMLButtonElement>(null);

  const load = async () => {
    setState("loading");
    try {
      await onLoad();
      setState("idle");
    } catch {
      setState("error");
    }
  };

  const show = () => {
    setOpen(true);
    if (!options?.length && state !== "loading") void load();
  };

  /** Closed: the keyboard goes back to the button that opened it */
  const close = () => {
    setOpen(false);
    window.requestAnimationFrame(() => opener.current?.focus({ preventScroll: true }));
  };

  // The script shows the new hook at once; the page saves it
  const use = async (i: number) => {
    close();
    try {
      await onUse(i);
      toast("Hook swapped", { description: "Your old hook is in the list if you want it back." });
    } catch {
      toast("Couldn't swap the hook", { description: "The opening is back as it was. Please try again.", tone: "error" });
    }
  };

  return (
    <div className="mt-3">
      <button
        ref={opener}
        type="button"
        onClick={show}
        aria-haspopup="dialog"
        className="group inline-flex items-center gap-1.5 min-h-9 -ml-1 px-1 text-[14px] font-medium text-body hover:text-ink transition-colors cursor-pointer"
      >
        <Sparkles className="w-4 h-4 transition-transform duration-200 group-hover:rotate-12" style={{ color: MARK.purple }} aria-hidden="true" />
        Try other hooks
      </button>
      <HookPicker open={open} options={options} current={current} state={state} onRetry={load} onUse={use} onClose={close} />
    </div>
  );
}

/** The hook picker: a centred window on wide screens, a sheet from the bottom on phones. */
function HookPicker({
  open,
  ...sheet
}: {
  open: boolean;
  options?: HookOption[];
  current?: { hook: string; onScreenText?: string };
  state: "idle" | "loading" | "error";
  onRetry: () => void;
  onUse: (index: number) => void;
  onClose: () => void;
}) {
  const isClient = useSyncExternalStore(noWatch, () => true, () => false);
  if (!isClient) return null;
  // On <body>: a script card can sit inside a moving (transformed) parent, which would hold a fixed window
  return createPortal(<AnimatePresence>{open && <HookSheet key="hooks" {...sheet} />}</AnimatePresence>, document.body);
}

function HookSheet({
  options,
  current,
  state,
  onRetry,
  onUse,
  onClose,
}: {
  options?: HookOption[];
  current?: { hook: string; onScreenText?: string };
  state: "idle" | "loading" | "error";
  onRetry: () => void;
  onUse: (index: number) => void;
  onClose: () => void;
}) {
  const wide = useSyncExternalStore(watchWide, () => window.matchMedia(WIDE).matches, () => true);
  const reduce = useReducedMotion();
  const id = useId();
  /** The hook chosen, or null for the current one */
  const [picked, setPicked] = useState<number | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const leaving = useRef(false);

  const leave = (then: () => void) => {
    if (leaving.current) return; // a second click while it closes
    leaving.current = true;
    then();
  };

  // While open: Esc closes, the page behind doesn't scroll, and the keyboard starts on the current hook
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      leave(onClose);
    };
    window.addEventListener("keydown", onKey, true);
    const before = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const start = panel.current?.querySelector<HTMLElement>("input:checked") ?? panel.current;
    start?.focus({ preventScroll: true });
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.body.style.overflow = before;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** Tab and Shift+Tab go round inside the window */
  const trap = (e: ReactKeyboardEvent) => {
    if (e.key !== "Tab" || !panel.current || leaving.current) return;
    const stops = [...panel.current.querySelectorAll<HTMLElement>("button:not(:disabled), input")].filter(
      // A radio group is one stop: its checked one (the first, when none is)
      (el) => !(el instanceof HTMLInputElement) || el.checked || (!panel.current!.querySelector(`input[name="${el.name}"]:checked`) && el === panel.current!.querySelector(`input[name="${el.name}"]`))
    );
    if (!stops.length) return;
    const first = stops[0];
    const last = stops[stops.length - 1];
    const at = document.activeElement;
    if (e.shiftKey && (at === first || at === panel.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && (at === last || at === panel.current)) {
      e.preventDefault();
      first.focus();
    }
  };

  const loading = !options?.length && state === "loading";
  const failed = !options?.length && state === "error";
  const motionProps = reduce
    ? { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 0 } }
    : wide
      ? {
          initial: { opacity: 0, y: 14, scale: 0.98 },
          animate: { opacity: 1, y: 0, scale: 1, transition: { type: "spring" as const, stiffness: 320, damping: 30 } },
          exit: { opacity: 0, y: 8, scale: 0.98, transition: { duration: 0.18, ease: [0.5, 0, 0.75, 0] as const } },
        }
      : {
          initial: { y: "100%" },
          animate: { y: 0, transition: { duration: 0.34, ease: EASE_OUT } },
          exit: { y: "100%", transition: { duration: 0.24, ease: [0.5, 0, 0.75, 0] as const } },
        };

  return (
    <motion.div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center sm:p-6 bg-scrim"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      onClick={() => leave(onClose)}
      data-lenis-prevent
    >
      <motion.div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-labelledby={`${id}-title`}
        tabIndex={-1}
        onKeyDown={trap}
        onClick={(e) => e.stopPropagation()}
        {...motionProps}
        className="relative w-full sm:max-w-[560px] max-h-[88dvh] sm:max-h-[min(760px,calc(100dvh-48px))] flex flex-col bg-surface rounded-t-[16px] sm:rounded-[12px] overflow-hidden outline-none"
      >
        <div className="shrink-0 px-5 sm:px-6 pt-3 sm:pt-5">
          <span className="mx-auto mb-3 block h-1 w-10 rounded-full bg-line sm:hidden" aria-hidden="true" />
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 id={`${id}-title`} className={`${display} flex items-center gap-2 text-[19px] leading-tight font-semibold text-ink`}>
                <Sparkles className="w-[18px] h-[18px] shrink-0" style={{ color: MARK.purple }} aria-hidden="true" />
                Pick a new hook
              </h2>
              <p className="mt-1 text-[14px] leading-snug text-soft text-pretty">Other ways to open this Reel. Your old hook stays in the list.</p>
            </div>
            <button
              type="button"
              onClick={() => leave(onClose)}
              className="w-9 h-9 -mr-2 -mt-1 shrink-0 rounded-full flex items-center justify-center text-soft hover:text-ink hover:bg-field transition-colors cursor-pointer"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Not a <fieldset>: Chrome won't let one scroll inside a flex column. The radios share a name, so arrow keys still move between them. */}
        <div role="radiogroup" aria-labelledby={`${id}-title`} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 sm:px-6 pt-4 pb-5 space-y-2.5">
          {current?.hook && (
            <HookChoice
              name={id}
              id={`${id}-current`}
              checked={picked === null}
              onPick={() => setPicked(null)}
              note="Your hook now"
              hook={current.hook}
              onScreenText={current.onScreenText}
            />
          )}
          {loading && (
            <div aria-live="polite">
              <div className="py-2 text-soft">
                <LatticeLoader label="Loopy is writing 5 new hooks" pattern="orbit" fontSize={13} />
              </div>
              {[0, 1, 2].map((i) => (
                <motion.div
                  key={i}
                  aria-hidden="true"
                  className="mt-2.5 rounded-[10px] bg-field p-4"
                  animate={reduce ? undefined : { opacity: [0.55, 1, 0.55] }}
                  transition={{ duration: 2.2, repeat: Infinity, ease: "easeInOut", delay: i * 0.25 }}
                >
                  <span className="block h-4 w-[85%] rounded bg-hair" />
                  <span className="mt-2 block h-4 w-[60%] rounded bg-hair" />
                  <span className="mt-3 block h-5 w-28 rounded-md bg-hair" />
                </motion.div>
              ))}
              <SlowNote className="mt-3" />
            </div>
          )}
          {failed && (
            <div role="alert" className="rounded-[10px] bg-field p-4">
              <p className="flex items-start gap-2 text-[15px] leading-relaxed text-ink">
                <CircleAlert className="mt-[4px] w-4 h-4 shrink-0" style={{ color: MARK.red }} aria-hidden="true" />
                Couldn&apos;t write new hooks just now.
              </p>
              <button type="button" onClick={onRetry} className={`${SECONDARY_INLINE} mt-3 ml-6 h-9 text-[14px]`}>
                <RotateCcw className="w-4 h-4 text-soft" aria-hidden="true" />
                Try again
              </button>
            </div>
          )}
          {options?.map((o, i) => (
            <motion.div
              key={`${o.hook}-${i}`}
              initial={reduce ? false : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.26, ease: EASE_OUT, delay: 0.04 + i * 0.04 }}
            >
              <HookChoice
                name={id}
                id={`${id}-${i}`}
                checked={picked === i}
                onPick={() => setPicked(i)}
                note={o.formula === EARLIER_HOOK ? "Your earlier hook" : undefined}
                hook={o.hook}
                onScreenText={o.onScreenText}
                why={o.why}
              />
            </motion.div>
          ))}
        </div>

        <div className="shrink-0 flex items-center justify-end gap-2.5 px-5 sm:px-6 py-3.5 border-t border-edge bg-surface pb-[max(14px,env(safe-area-inset-bottom))]">
          <button type="button" onClick={() => leave(onClose)} className={`${SECONDARY_INLINE} flex-1 sm:flex-none`}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => picked !== null && leave(() => onUse(picked))}
            disabled={picked === null}
            className={`${PRIMARY_INLINE} flex-1 sm:flex-none`}
          >
            Use this hook
          </button>
        </div>
      </motion.div>
    </motion.div>
  );
}

/** One hook in the picker, picked like a radio button (arrow keys move between them). */
function HookChoice({
  name,
  id,
  checked,
  onPick,
  note,
  hook,
  onScreenText,
  why,
}: {
  name: string;
  id: string;
  checked: boolean;
  onPick: () => void;
  /** Plain words under it, like "Your hook now" */
  note?: string;
  hook: string;
  onScreenText?: string;
  why?: string;
}) {
  return (
    <label
      className={`flex gap-3 rounded-[10px] border-[1.5px] p-3.5 sm:p-4 cursor-pointer transition-colors duration-200 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ink ${
        checked ? "" : "bg-field border-transparent hover:bg-hover"
      }`}
      style={checked ? { background: TINT.purple, borderColor: LINE.purple } : undefined}
    >
      <input type="radio" name={name} className="sr-only" checked={checked} onChange={onPick} aria-labelledby={`${id}-hook`} aria-describedby={`${id}-more`} />
      <span
        aria-hidden="true"
        className="mt-px w-5 h-5 shrink-0 rounded-full border-2 flex items-center justify-center transition-colors duration-200"
        style={{ borderColor: checked ? MARK.purple : "var(--c-line-strong)" }}
      >
        {checked && <motion.span className="w-2.5 h-2.5 rounded-full" style={{ background: MARK.purple }} initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", stiffness: 500, damping: 28 }} />}
      </span>
      <span className="min-w-0 flex-1">
        <span id={`${id}-hook`} className="block text-[16px] leading-snug font-semibold text-ink text-pretty">
          {hook}
        </span>
        <span id={`${id}-more`} className="block">
          {onScreenText && <span className="mt-2 inline-block rounded-md bg-ink px-2 py-0.5 text-[13px] font-semibold text-page">{onScreenText}</span>}
          {why && <span className="mt-2 block text-[14px] leading-relaxed text-soft text-pretty">{why}</span>}
          {note && <span className="mt-2 block text-[14px] leading-relaxed text-soft">{note}</span>}
        </span>
      </span>
    </label>
  );
}

// ─── The caption ───

/** A script's caption, set the way the feed shows it: the first line, then "… more". */
export function CaptionBlock({ caption }: { caption: ScriptCaption }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    if (await copyText(captionText(caption), "Caption")) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  };

  return (
    <div className="rounded-[8px] bg-field p-4">
        <p className="text-[15px] leading-relaxed text-ink">
          {caption.firstLine}
          {!open && <span className="text-muted"> … more</span>}
        </p>
        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.26, ease: EASE_OUT }}
              className="overflow-hidden"
            >
              <div className="pt-3 space-y-3 text-[14px] leading-relaxed text-body">
                {caption.body.split(/\n{2,}/).map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
                {caption.ask && <p className="font-medium text-ink">{caption.ask}</p>}
                {caption.hashtags.length > 0 && <p style={{ color: MARK.blue }}>{caption.hashtags.join(" ")}</p>}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          <span className="text-[13px] text-muted tabular-nums">
            {caption.firstLine.length} of {VISIBLE_CHARS} characters before &ldquo;… more&rdquo;
          </span>
          <span className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setOpen((o) => !o)}
              aria-expanded={open}
              className="h-8 px-2.5 whitespace-nowrap text-[13px] font-medium text-soft hover:text-ink cursor-pointer"
            >
              {open ? "Show less" : "Show the full caption"}
            </button>
            <button type="button" onClick={copy} className={`${SECONDARY_INLINE} h-8 whitespace-nowrap text-[13px]`}>
              {copied ? <MiniTick size={14} /> : <Copy className="w-3.5 h-3.5 text-soft" aria-hidden="true" />}
              {copied ? "Copied" : "Copy caption"}
            </button>
          </span>
        </div>
    </div>
  );
}

// ─── The profile score ───

/** The most points any one part is worth */
const MOST = Math.max(...PROFILE_PARTS.map((p) => p.max));

/** Screenshots are shrunk in the browser before they're sent: quicker, and they cost less to read. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    return file; // HEIC in a browser that can't draw it: send it as it is
  }
}

/**
 * For reading the @username: the top of each screenshot, where Instagram shows it, stacked into one
 * small image. One image costs the same to read however many screenshots there are.
 */
async function topsForReading(files: File[]): Promise<Blob[]> {
  try {
    const bitmaps = await Promise.all(files.map((f) => createImageBitmap(f)));
    const parts = bitmaps.map((bitmap) => {
      // A tall phone screenshot: its top half. A wide or already cropped one: all of it.
      const height = bitmap.height > bitmap.width * 1.3 ? Math.round(bitmap.height / 2) : bitmap.height;
      const scale = Math.min(1, (bitmap.width > bitmap.height ? 1024 : 768) / bitmap.width);
      return { bitmap, height, w: Math.round(bitmap.width * scale), h: Math.round(height * scale) };
    });
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(...parts.map((p) => p.w));
    canvas.height = parts.reduce((sum, p) => sum + p.h, 0);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No canvas");
    ctx.fillStyle = "white"; // behind a narrower screenshot (a JPEG can't be see-through)
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    let y = 0;
    for (const p of parts) {
      ctx.drawImage(p.bitmap, 0, 0, p.bitmap.width, p.height, 0, y, p.w, p.h);
      y += p.h;
      p.bitmap.close();
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    if (blob) return [blob];
  } catch {
    // HEIC in a browser that can't draw it: sent as they are, below
  }
  return Promise.all(files.map(shrink));
}

/**
 * The profile photo cut out of the image sent for reading, as a small round picture (a data: URL, kept
 * only on this page). Undefined when the box isn't believable or the image can't be drawn (HEIC).
 */
async function cutOutPhoto(image: Blob | undefined, box: PhotoBox["box"]): Promise<string | undefined> {
  if (!image) return undefined;
  try {
    const bitmap = await createImageBitmap(image);
    const crop = photoCrop(box, bitmap.width, bitmap.height);
    if (!crop) {
      bitmap.close();
      return undefined;
    }
    const size = Math.min(150, crop.size);
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext("2d");
    if (!ctx) return undefined;
    ctx.beginPath();
    ctx.arc(size / 2, size / 2, size / 2, 0, Math.PI * 2);
    ctx.clip();
    ctx.drawImage(bitmap, crop.x, crop.y, crop.size, crop.size, 0, 0, size, size);
    bitmap.close();
    return canvas.toDataURL("image/png");
  } catch {
    return undefined;
  }
}

/** What Loopy read off the screenshots, and the profile found for it (/api/intelligence/profile/read) */
interface ScreenshotRead {
  username?: string;
  fullName?: string;
  /** What the screenshot showed besides the username */
  seen?: ScreenDetails;
  profile?: InstagramProfile;
  /** The lookup failed, so the card shows what the screenshot gave */
  problem?: "notFound" | "blocked";
  /** The photo cut out of the screenshot */
  picture?: string;
}

export function ProfileScoreCard({
  score,
  onScore,
}: {
  score?: ProfileScore;
  onScore: (text: string, images: Blob[], username?: string) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(!score);
  const [files, setFiles] = useState<File[]>([]);
  const input = useRef<HTMLInputElement>(null);
  // "Score my profile" first reads the @username off the screenshots and finds that profile. The
  // score waits for "Yes, score this profile", or "Score it anyway" when no username shows.
  const [reading, setReading] = useState<ProgressState>("idle");
  const [read, setRead] = useState<ScreenshotRead | null>(null);
  const [scoring, setScoring] = useState<ProgressState>("idle");
  /** They said "Not me": ask for a screenshot of their own profile */
  const [notMine, setNotMine] = useState(false);
  const busy = reading !== "idle" || scoring !== "idle";

  /** New screenshots are read again */
  const changeFiles = (next: (prev: File[]) => File[]) => {
    setFiles(next);
    setRead(null);
    setNotMine(false);
  };

  const reset = () => {
    setEditing(false);
    setFiles([]);
    setRead(null);
    setNotMine(false);
  };

  const readUsername = async () => {
    if (!files.length) {
      toast("Add a screenshot first", { description: "The top of your profile, where your @username shows.", tone: "error" });
      return;
    }
    setReading("busy");
    try {
      const form = new FormData();
      const sent = await topsForReading(files);
      for (const image of sent) form.append("images", image);
      const res = await fetch("/api/intelligence/profile/read", { method: "POST", body: form });
      const data = (await res.json().catch(() => ({}))) as ScreenshotRead & { error?: string };
      if (!res.ok) throw new Error(data.error || "Please try again in a moment.");
      // The photo's place is in the very image that was sent
      const photo = data.seen?.photo;
      const picture = photo ? await cutOutPhoto(sent[photo.image], photo.box) : undefined;
      setReading("done");
      await new Promise((done) => window.setTimeout(done, 400));
      setRead({ username: data.username, fullName: data.fullName, seen: data.seen, profile: data.profile, problem: data.problem, picture });
    } catch (err) {
      toast("Couldn't read your screenshot", { description: err instanceof Error ? err.message : "Please try again.", tone: "error" });
    } finally {
      setReading("idle");
    }
  };

  /** Scores the screenshots: for the profile they confirmed, or with no username ("Score it anyway") */
  const scoreIt = async (username?: string) => {
    setScoring("busy");
    try {
      await onScore("", await Promise.all(files.map(shrink)), username);
      // The button shows its tick, then the score takes its place
      setScoring("done");
      await new Promise((done) => window.setTimeout(done, 700));
      reset();
    } catch (err) {
      toast("Couldn't score the profile", { description: err instanceof Error ? err.message : "Please try again.", tone: "error" });
    } finally {
      setScoring("idle");
    }
  };

  const notMe = () => {
    setFiles([]);
    setRead(null);
    setNotMine(true);
  };

  // Thumbnails of the chosen screenshots, released when they change
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const add = (list: FileList | null) => {
    const picked = Array.from(list ?? []).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    if (picked.length && !busy) changeFiles((prev) => [...prev, ...picked].slice(0, 2));
  };

  const showResult = score && !editing;
  const unseen = score?.parts.filter((p) => p.score === null) ?? [];

  return (
    <section aria-labelledby="profile-title" className="mt-10 @2xl:mt-12 rounded-[12px] bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="profile-title" className={sectionTitle}>
            Your Instagram profile
          </h2>
          <p className="mt-1 text-[15px] leading-relaxed text-soft max-w-[64ch] text-pretty">
            Someone who finds one of your Reels decides in about three seconds whether to follow. Loopy scores your profile the way
            they see it, out of 100, and rewrites the parts that lose points.
          </p>
        </div>
        {showResult && (
          <button type="button" onClick={() => setEditing(true)} className={SECONDARY_INLINE}>
            <RotateCcw className="w-4 h-4 text-soft" aria-hidden="true" />
            Score it again
          </button>
        )}
      </div>

      {showResult ? (
        <div className="mt-5">
          <WhoseProfile profile={score.profile} />
          {/* The score and what to fix stay in view beside the 12 parts. Only the parts share their grid,
              so the pinned column lets go where the parts end instead of sliding over the rewrites. */}
          <div className="grid gap-6 @4xl:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] items-start">
            <div className="@4xl:sticky @4xl:top-[124px]">
              {/* The score, as a heart that fills up to it */}
              <div className="flex items-center gap-5">
                <div className="relative shrink-0">
                  <LiquidHeart score={score.total} color={LINE.pink} shade={TINT.pink} />
                  <p className={`${display} absolute inset-0 flex items-center justify-center pb-2 text-[38px] leading-none font-semibold text-on-heart tabular-nums`}>
                    {score.total}
                    <span className="sr-only"> out of 100</span>
                  </p>
                </div>
                <div className="min-w-0">
                  <p className="text-[17px] font-semibold text-ink">out of 100</p>
                  <p className="mt-1 text-[14px] leading-relaxed text-soft text-pretty">
                    {unseen.length
                      ? `From ${12 - unseen.length} of 12 parts. ${unseen.map((p) => p.name).join(", ")} ${unseen.length === 1 ? "wasn't" : "weren't"} visible.`
                      : "From all 12 parts."}
                  </p>
                </div>
              </div>
              {score.fixes.length > 0 && (
                <>
                  <div className="mt-5 rounded-[8px] px-4 py-3.5" style={{ background: TINT.purple }}>
                    <h3 className="text-[15px] font-semibold" style={{ color: MARK.purple }}>
                      Fix these first
                    </h3>
                    <ol className="mt-2 space-y-2">
                      {score.fixes.map((f, i) => (
                        <li key={f} className="flex gap-2 text-[15px] leading-relaxed text-ink">
                          <span className="w-5 shrink-0 font-semibold tabular-nums" style={{ color: MARK.purple }}>
                            {i + 1}.
                          </span>
                          <span className="min-w-0 text-pretty">{f}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                </>
              )}
            </div>
            <ul className="space-y-0">
              {score.parts.map((p, i) => (
                <li key={p.id} className="py-2.5 border-t border-edge first:border-t-0 first:pt-0">
                  <div className="flex items-baseline justify-between gap-3">
                    <span className="text-[15px] font-medium text-ink">{p.name}</span>
                    <span className="text-[14px] font-medium tabular-nums" style={{ color: p.score === null ? "var(--c-muted)" : MARK[doing(p.score, p.max)] }}>
                      {p.score === null ? "Not visible" : `${p.score} of ${p.max}`}
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 rounded-full bg-field overflow-hidden" aria-hidden="true">
                    <motion.div
                      className="h-full rounded-full origin-left"
                      style={{ background: p.score === null ? "transparent" : LINE[doing(p.score, p.max)] }}
                      initial={{ scaleX: 0 }}
                      animate={{ scaleX: p.score === null ? 0 : p.score / p.max }}
                      transition={{ duration: 0.6, ease: EASE_OUT, delay: 0.1 + i * 0.04 }}
                    />
                  </div>
                  {p.note && <p className="mt-1.5 text-[14px] leading-relaxed text-soft text-pretty">{p.note}</p>}
                </li>
              ))}
            </ul>
          </div>
          {(score.rewrites.nameField || score.rewrites.bio || score.rewrites.highlights || score.rewrites.pinned) && (
            <div className="mt-6 rounded-[8px] p-4 sm:p-5" style={{ background: TINT.green }}>
              <h3 className="text-[16px] font-semibold" style={{ color: MARK.green }}>
                Loopy&apos;s rewrites
              </h3>
              <dl className="mt-3 grid gap-4 @3xl:grid-cols-2">
                {score.rewrites.nameField && <Rewrite term="Name field" text={score.rewrites.nameField} />}
                {score.rewrites.bio && <Rewrite term="Bio" text={score.rewrites.bio} />}
                {score.rewrites.highlights && (
                  <div>
                    <dt className={label}>Highlights</dt>
                    <dd className="mt-1.5 flex flex-wrap gap-1.5">
                      {score.rewrites.highlights.map((h) => (
                        <span key={h} className="inline-flex items-center h-8 px-3 rounded-full text-[14px] text-ink"
                          style={{ background: fade(LINE.green, 25) }}>
                          {h}
                        </span>
                      ))}
                    </dd>
                  </div>
                )}
                {score.rewrites.pinned && (
                  <div>
                    <dt className={label}>Posts to pin</dt>
                    <dd className="mt-1.5">
                      <ol className="space-y-1.5">
                        {score.rewrites.pinned.map((p, i) => (
                          <li key={p} className="flex gap-2 text-[15px] leading-relaxed text-ink">
                            <span className="w-5 shrink-0 font-semibold tabular-nums" style={{ color: MARK.green }}>
                              {i + 1}.
                            </span>
                            <span className="min-w-0">{p}</span>
                          </li>
                        ))}
                      </ol>
                    </dd>
                  </div>
                )}
              </dl>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-5 grid gap-6 @4xl:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <div>
            <AnimatePresence initial={false}>
              {notMine && (
                <motion.p
                  key="not-mine"
                  role="status"
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.25, ease: EASE_OUT }}
                  className="overflow-hidden"
                >
                  <span className="flex items-start gap-2 pb-3 text-[15px] leading-relaxed text-ink">
                    <ImagePlus className="mt-[3px] w-4 h-4 shrink-0" style={{ color: MARK.pink }} aria-hidden="true" />
                    <span className="text-pretty">Add a screenshot of your own profile, the top part where your @username shows.</span>
                  </span>
                </motion.p>
              )}
            </AnimatePresence>
            <input
              ref={input}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
              multiple
              className="sr-only"
              onChange={(e) => {
                add(e.target.files);
                e.target.value = "";
              }}
            />
            <div
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                add(e.dataTransfer.files);
              }}
              className="rounded-[8px] border border-dashed p-4"
              style={{ background: TINT.pink, borderColor: fade(LINE.pink, 50) }}
            >
              {previews.length > 0 ? (
                <div className="flex flex-wrap gap-3">
                  {previews.map((src, i) => (
                    <div key={src} className="relative">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={src} alt={`Screenshot ${i + 1}`} className="h-28 w-auto rounded-lg object-cover" />
                      <button
                        type="button"
                        onClick={() => changeFiles((prev) => prev.filter((_, j) => j !== i))}
                        disabled={busy}
                        aria-label={`Remove screenshot ${i + 1}`}
                        className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-line text-ink flex items-center justify-center hover:bg-line-hover cursor-pointer disabled:opacity-50 disabled:cursor-default"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  {files.length < 2 && (
                    <button
                      type="button"
                      onClick={() => input.current?.click()}
                      disabled={busy}
                      className="h-28 w-20 rounded-lg bg-raised hover:bg-hair text-muted flex items-center justify-center cursor-pointer disabled:opacity-50 disabled:cursor-default"
                      aria-label="Add another screenshot"
                    >
                      <ImagePlus className="w-5 h-5" />
                    </button>
                  )}
                </div>
              ) : (
                <button type="button" onClick={() => input.current?.click()} className="w-full flex flex-col items-center gap-1.5 py-5 text-center cursor-pointer group">
                  <ImagePlus className="w-6 h-6 transition-transform duration-200 group-hover:-translate-y-[2px]" style={{ color: MARK.pink }} aria-hidden="true" />
                  <span className="text-[15px] font-semibold text-ink">Add screenshots of your profile</span>
                  <span className="text-[14px] text-body text-pretty">The top of your profile, and your grid if you like. Up to 2.</span>
                </button>
              )}
            </div>
            {/* Read first: the card asks "Is this you?" (or says no username shows) where the button was */}
            <AnimatePresence initial={false} mode="wait">
              <motion.div
                key={!read ? "score" : read.username ? `is-this-you-${read.username}` : "no-username"}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -4 }}
                transition={{ duration: 0.22, ease: EASE_OUT }}
              >
                {!read ? (
                  <>
                    <div className="mt-4 flex flex-wrap items-center gap-3">
                      <Magnetic>
                        <ProgressButton state={reading} label="Score my profile" busyLabel="Reading your username…" doneLabel="Read" onClick={readUsername} seconds={4} primary />
                      </Magnetic>
                      {score && (
                        <button type="button" onClick={() => setEditing(false)} className="h-10 px-3 text-[14px] font-medium text-soft hover:text-ink cursor-pointer">
                          Back to the last score
                        </button>
                      )}
                    </div>
                    {reading === "busy" && <SlowNote className="mt-3" />}
                  </>
                ) : read.username ? (
                  <IsThisYou
                    profile={mergeProfile(read.username, read.seen ?? { fullName: read.fullName }, read.profile, read.picture)}
                    problem={read.problem}
                    state={scoring}
                    onYes={() => scoreIt(read.username)}
                    onNo={notMe}
                  />
                ) : (
                  <NoUsername state={scoring} onScoreAnyway={() => scoreIt()} />
                )}
              </motion.div>
            </AnimatePresence>
            <p className="mt-3 text-[13px] text-muted">Screenshots are only read to score your profile. They aren&apos;t saved.</p>
          </div>
          <div className="rounded-[8px] bg-raised px-5 py-4">
            <h3 className="text-[15px] font-semibold text-ink">What Loopy checks, out of 100</h3>
            {/* Each part's bar is how many of the 100 points it's worth */}
            <ul className="mt-2">
              {PROFILE_PARTS.map((p) => (
                <li key={p.id} className="grid grid-cols-[minmax(0,1fr)_72px_24px] items-center gap-3 py-1.5">
                  <span className="text-[14px] text-body">{p.name}</span>
                  <span className="h-1.5 rounded-full" style={{ width: `${(p.max / MOST) * 100}%`, background: LINE.pink }} aria-hidden="true" />
                  <span className="text-[14px] text-right tabular-nums text-soft">{p.max}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </section>
  );
}

// ─── Whose profile it is ───

/** Their picture, or the first letter of their name when there isn't one. */
function Avatar({ picture, label, size }: { picture?: string; label?: string; size: number }) {
  const ring = { boxShadow: `0 0 0 2px var(--c-surface), 0 0 0 3.5px ${fade(LINE.pink, 70)}` };
  if (picture) {
    // A small data: URL kept with the score (Instagram's own picture links expire)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={picture} alt="" width={size} height={size} className="shrink-0 rounded-full object-cover" style={{ width: size, height: size, ...ring }} />;
  }
  const letter = label?.replace(/^@/, "").charAt(0).toUpperCase();
  return (
    <span
      aria-hidden="true"
      className="shrink-0 rounded-full flex items-center justify-center font-semibold"
      style={{ width: size, height: size, background: TINT.pink, color: MARK.pink, fontSize: Math.round(size * 0.42), ...ring }}
    >
      {letter || <AtSign style={{ width: size * 0.45, height: size * 0.45 }} />}
    </span>
  );
}

const READ_FROM: Record<ScoredProfile["from"], string> = {
  instagram: "Read from Instagram",
  screenshot: "Read from your screenshot",
  text: "From what you pasted",
};

/** At the top of a score: whose profile was scored, so a mistyped username shows at once. */
function WhoseProfile({ profile }: { profile?: ScoredProfile }) {
  if (!profile) return null; // scored before usernames were kept
  const { username, fullName } = profile;
  return (
    <div className="mb-6 flex items-center gap-3.5 min-w-0">
      <Avatar picture={profile.picture} label={fullName || username} size={44} />
      <div className="min-w-0">
        {username ? (
          <>
            <p className="text-[17px] font-semibold text-ink break-all">@{username}</p>
            <p className="mt-0.5 text-[14px] text-soft text-pretty">
              {fullName ? `${fullName} · ` : ""}
              {READ_FROM[profile.from]}
            </p>
          </>
        ) : (
          <>
            <p className="text-[16px] font-semibold text-ink">
              {profile.from === "text" ? "No username in what you pasted" : "Username not visible in the screenshot"}
            </p>
            <p className="mt-0.5 text-[14px] text-soft">Check that this is your profile.</p>
          </>
        )}
      </div>
    </div>
  );
}

/** The profile whose username Loopy read off the screenshot, to confirm before anything is scored. */
function IsThisYou({
  profile,
  problem,
  state,
  onYes,
  onNo,
}: {
  /** The screenshot's details first, the looked-up copy for the gaps (mergeProfile) */
  profile: MergedProfile;
  /** Why the looked-up copy is missing, when the card shows only what the screenshot gave */
  problem?: ScreenshotRead["problem"];
  state: ProgressState;
  onYes: () => void;
  onNo: () => void;
}) {
  const counts = [
    [profile.posts, "posts"],
    [profile.followers, "followers"],
    [profile.following, "following"],
  ].filter((c): c is [string, string] => Boolean(c[0]));
  return (
    <div role="group" aria-labelledby="is-this-you" aria-live="polite" className="mt-4 rounded-[10px] border p-4 sm:p-5" style={{ background: TINT.pink, borderColor: fade(LINE.pink, 35) }}>
      <h3 id="is-this-you" className="flex items-center gap-2 text-[15px] font-semibold" style={{ color: MARK.pink }}>
        <UserRoundCheck className="w-4 h-4" aria-hidden="true" />
        Is this you?
      </h3>
      <div className="mt-3 flex items-center gap-3.5 min-w-0">
        <Avatar picture={profile.picture} label={profile.fullName || profile.username} size={56} />
        <div className="min-w-0">
          <p className="text-[17px] font-semibold text-ink break-all">@{profile.username}</p>
          {profile.fullName && <p className="mt-0.5 text-[15px] text-body break-words">{profile.fullName}</p>}
        </div>
      </div>
      <p className={`mt-3 text-[15px] leading-relaxed whitespace-pre-line line-clamp-4 break-words ${profile.bio ? "text-ink" : "text-muted"}`}>
        {profile.bio || (profile.noBio === "empty" ? "No bio" : "Couldn't read your bio from here")}
      </p>
      {/* As written, not a link: it's their own, and the app never opens addresses it read */}
      {profile.link && (
        <p className="mt-1 text-[14px] font-medium break-all" style={{ color: MARK.blue }}>
          {profile.link}
        </p>
      )}
      {counts.length > 0 && (
        <p className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-[14px] text-soft">
          {counts.map(([n, what]) => (
            <span key={what}>
              <span className="font-semibold text-ink tabular-nums">{n}</span> {what}
            </span>
          ))}
        </p>
      )}
      <p className="mt-2 text-[13px] text-muted text-pretty">{whereFrom(profile, problem)}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2.5">
        <ProgressButton
          state={state}
          label="Yes, score this profile"
          busyLabel="Scoring your profile…"
          doneLabel="Scored"
          onClick={onYes}
          seconds={12}
          primary
        />
        <button type="button" onClick={onNo} disabled={state !== "idle"} className={SECONDARY_INLINE}>
          Not me
        </button>
      </div>
      {state === "busy" && <SlowNote className="mt-3" />}
    </div>
  );
}

/** No username could be read off the screenshot: ask for the top of the profile, or score it anyway. */
function NoUsername({ state, onScoreAnyway }: { state: ProgressState; onScoreAnyway: () => void }) {
  return (
    <div className="mt-4">
      <p role="status" className="flex items-start gap-2 text-[15px] leading-relaxed text-ink">
        <CircleAlert className="mt-[4px] w-4 h-4 shrink-0" style={{ color: MARK.pink }} aria-hidden="true" />
        <span className="text-pretty">We couldn&apos;t read a username in this screenshot. Add one of the top of your profile, where your @username shows.</span>
      </p>
      <div className="mt-3 pl-6">
        <ProgressButton state={state} label="Score it anyway" busyLabel="Scoring your profile…" doneLabel="Scored" onClick={onScoreAnyway} seconds={12} />
      </div>
      {state === "busy" && <SlowNote className="mt-3 pl-6" />}
    </div>
  );
}

function Rewrite({ term, text }: { term: string; text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div>
      <dt className={label}>{term}</dt>
      <dd className="mt-1 flex items-start justify-between gap-3">
        <span className="text-[15px] leading-relaxed text-ink whitespace-pre-line">{text}</span>
        <button
          type="button"
          onClick={async () => {
            if (await copyText(text, term)) {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1800);
            }
          }}
          aria-label={`Copy the ${term.toLowerCase()}`}
          className="shrink-0 w-8 h-8 rounded-full flex items-center justify-center text-muted hover:text-ink hover:bg-hair transition cursor-pointer"
        >
          {copied ? <MiniTick size={15} /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
        </button>
      </dd>
    </div>
  );
}
