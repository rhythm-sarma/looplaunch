"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, Copy, ImagePlus, RotateCcw, Sparkles, X } from "lucide-react";
import { PROFILE_PARTS, VISIBLE_CHARS, captionText } from "@/lib/intelligence/instagram";
import type { HookOption, ProfileScore, ScriptCaption } from "@/lib/intelligence/types";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { LiquidHeart } from "@/components/ui/LiquidHeart";
import { Magnetic } from "@/components/ui/Magnetic";
import { MiniTick } from "@/components/ui/MiniTick";
import { ProgressButton, type ProgressState } from "@/components/ui/ProgressButton";
import { SECONDARY_INLINE } from "@/components/ui/fields";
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

/** Other ways to open a script, inside its "First 3 seconds" box. */
export function HookLab({
  options,
  onLoad,
  onUse,
}: {
  options?: HookOption[];
  /** Writes the options (once) */
  onLoad: () => Promise<unknown>;
  onUse: (index: number) => Promise<unknown>;
}) {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const lastUse = useRef(0);

  const toggle = async () => {
    const next = !open;
    setOpen(next);
    if (next && !options?.length && state !== "loading") {
      setState("loading");
      try {
        await onLoad();
        setState("idle");
      } catch {
        setState("error");
      }
    }
  };

  // The script shows the new hook at once. A double click mustn't swap it straight back.
  const use = async (i: number, at: number) => {
    if (lastUse.current && at - lastUse.current < 600) return;
    lastUse.current = at;
    try {
      await onUse(i);
      toast("Hook swapped", { description: "The old opening is in the list if you want it back." });
    } catch {
      toast("Couldn't swap the hook", { description: "The opening is back as it was. Please try again.", tone: "error" });
    }
  };

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="group inline-flex items-center gap-1.5 min-h-9 -ml-1 px-1 text-[14px] font-medium text-body hover:text-ink transition-colors cursor-pointer"
      >
        <Sparkles className="w-4 h-4" style={{ color: MARK.purple }} aria-hidden="true" />
        {open ? "Hide other hooks" : options?.length ? "See other hooks" : "Try other hooks"}
        <ChevronDown className={`w-4 h-4 text-soft transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <div className="pt-2 space-y-2">
              {state === "loading" && !options?.length && (
                <div className="py-2 text-soft">
                  <LatticeLoader label="Loopy is writing 5 new hooks" pattern="orbit" fontSize={13} />
                  <SlowNote className="mt-2" />
                </div>
              )}
              {state === "error" && !options?.length && (
                <p className="text-[13px] text-soft">
                  Couldn&apos;t write new hooks just now.{" "}
                  <button type="button" onClick={() => { setOpen(false); setState("idle"); }} className="text-ink underline underline-offset-4 cursor-pointer">
                    Try again
                  </button>
                </p>
              )}
              {options?.map((o, i) => (
                <motion.div
                  key={`${o.hook}-${i}`}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.3, ease: EASE_OUT, delay: i * 0.05 }}
                  className="rounded-[8px] bg-surface p-3.5"
                >
                  <p className="text-[13px] font-medium" style={{ color: MARK.purple }}>{o.formula}</p>
                  <p className="mt-1 text-[15px] leading-snug font-medium text-ink">{o.hook}</p>
                  {o.onScreenText && (
                    <p className="mt-2 inline-block rounded-md bg-ink px-2 py-0.5 text-[13px] font-semibold text-page">{o.onScreenText}</p>
                  )}
                  {o.why && <p className="mt-2 text-[13px] leading-relaxed text-soft">{o.why}</p>}
                  <button
                    type="button"
                    onClick={(e) => use(i, e.timeStamp)}
                    className={`${SECONDARY_INLINE} h-8 mt-3 text-[13px]`}
                  >
                    Use this hook
                  </button>
                </motion.div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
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

export function ProfileScoreCard({
  score,
  onScore,
}: {
  score?: ProfileScore;
  onScore: (text: string, images: Blob[]) => Promise<unknown>;
}) {
  const [editing, setEditing] = useState(!score);
  const [files, setFiles] = useState<File[]>([]);
  const [text, setText] = useState("");
  const [state, setState] = useState<ProgressState>("idle");
  const input = useRef<HTMLInputElement>(null);

  // Thumbnails of the chosen screenshots, released when they change
  const previews = useMemo(() => files.map((f) => URL.createObjectURL(f)), [files]);
  useEffect(() => () => previews.forEach((u) => URL.revokeObjectURL(u)), [previews]);

  const add = (list: FileList | null) => {
    const picked = Array.from(list ?? []).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    setFiles((prev) => [...prev, ...picked].slice(0, 2));
  };

  const submit = async () => {
    if (!files.length && text.trim().length < 10) {
      toast("Add your profile first", { description: "A screenshot of the top of your profile works best, or paste your name and bio.", tone: "error" });
      return;
    }
    setState("busy");
    try {
      await onScore(text.trim(), await Promise.all(files.map(shrink)));
      // The button shows its tick, then the score takes its place
      setState("done");
      await new Promise((done) => window.setTimeout(done, 700));
      setEditing(false);
      setFiles([]);
      setText("");
    } catch (err) {
      toast("Couldn't score the profile", { description: err instanceof Error ? err.message : "Please try again.", tone: "error" });
    } finally {
      setState("idle");
    }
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
                        onClick={() => setFiles((prev) => prev.filter((_, j) => j !== i))}
                        aria-label={`Remove screenshot ${i + 1}`}
                        className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-line text-ink flex items-center justify-center hover:bg-line-hover cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                  {files.length < 2 && (
                    <button
                      type="button"
                      onClick={() => input.current?.click()}
                      className="h-28 w-20 rounded-lg bg-raised hover:bg-hair text-muted flex items-center justify-center cursor-pointer"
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
            <label htmlFor="profile-text" className="block mt-4 text-[14px] text-soft">
              Or paste your handle, name, bio and link
            </label>
            <textarea
              id="profile-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="@yourhandle, your name, your bio and the link in it"
              className="mt-1.5 w-full rounded-[8px] bg-field border border-line-strong hover:border-line-hover focus:border-soft px-3.5 py-2.5 text-[14px] pointer-coarse:text-[16px] text-ink placeholder:text-muted outline-none resize-y transition-colors"
            />
            <div className="mt-4 flex flex-wrap items-center gap-3">
              <Magnetic>
                <ProgressButton state={state} label="Score my profile" busyLabel="Scoring your profile…" doneLabel="Scored" onClick={submit} seconds={12} primary />
              </Magnetic>
              {score && (
                <button type="button" onClick={() => setEditing(false)} className="h-10 px-3 text-[14px] font-medium text-soft hover:text-ink cursor-pointer">
                  Back to the last score
                </button>
              )}
            </div>
            {state === "busy" && <SlowNote className="mt-3" />}
            <p className="mt-2 text-[13px] text-muted">Screenshots are only read to score your profile. They aren&apos;t saved.</p>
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
