"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Copy, TextQuote } from "lucide-react";
import { dayShort, SCRIPT_FORMAT, scriptDayLabels, scriptText, statusOf, type StrategyRef } from "@/lib/intelligence/plan";
import type { ContentPreview, ContentTool, ScriptStatus, StrategyPlan, VideoScript } from "@/lib/intelligence/types";
import SlideCommit from "@/components/reactbits/SlideCommit";
import { MiniTick } from "@/components/ui/MiniTick";
import { ProgressButton, type ProgressState } from "@/components/ui/ProgressButton";
import { SECONDARY_INLINE } from "@/components/ui/fields";
import { toast } from "@/lib/toast";
import { display, sectionTitle } from "./display-font";
import { LINE, MARK, SCRIPT_PART, TINT } from "./plan-look";
import { EASE_OUT, rise } from "./tabs";
import { ToolCards, type Origin } from "./ToolCards";
import { CaptionBlock, HookLab, ProfileScoreCard } from "./InstagramTools";
import { SlowNote } from "./SlowNote";
import { ContentChecklist, StatusPicker } from "./ContentChecklist";

const card = "rounded-[12px] bg-surface";

export interface ContentFocus {
  script: string;
  key: number;
}

interface ContentTabProps {
  strategy: StrategyRef;
  plan: StrategyPlan;
  /** Resolves once the scripts are saved; rejects when they couldn't be written */
  onWriteScripts: () => Promise<unknown>;
  /** A jump here from a day's "View the script" or the mind map */
  focus: ContentFocus | null;
  onAskAbout: (prompt: string) => void;
  onOpenTool: (tool: ContentTool, origin: Origin) => void;
  /** What the tools found, when they have run: the first look on their cards */
  preview?: ContentPreview;
  onOpenDay: (day: number) => void;
  /** Captions for scripts written before captions came with them (one call for all) */
  onWriteCaptions: () => Promise<unknown>;
  /** The hook lab for one script (one call, then saved) */
  onLoadHooks: (scriptId: string) => Promise<unknown>;
  onUseHook: (scriptId: string, index: number) => Promise<unknown>;
  onScoreProfile: (text: string, images: Blob[]) => Promise<unknown>;
  /** The checklist: to film, editing, ready to post, posted (saved, no AI) */
  onSetStatus: (scriptId: string, status: ScriptStatus) => void;
  /** The tab's own questions, under the scripts */
  children: ReactNode;
}

const VIDEO_DAY = /\b(reels?|shorts?|videos?|film|filming|tiktoks?|vlog)\b/i;

/**
 * The Content tab: ready-to-film scripts for the plan. Loopy writes them when the founder slides
 * to ask (one AI call), then they sit here as cards: the hook for the first 3 seconds, what to
 * say, what to film, the words on screen and where viewers go next.
 */
export function ContentTab({
  strategy,
  plan,
  onWriteScripts,
  focus,
  onAskAbout,
  onOpenTool,
  preview,
  onOpenDay,
  onWriteCaptions,
  onLoadHooks,
  onUseHook,
  onScoreProfile,
  onSetStatus,
  children,
}: ContentTabProps) {
  const scripts = strategy.message.scripts ?? [];
  // The slider keeps its "done" moment before the cards take its place.
  const [sliding, setSliding] = useState(false);
  const showSlide = scripts.length === 0 || sliding;
  // A row in the checklist jumps to its card, the same way a link from another tab does.
  const [ownFocus, setOwnFocus] = useState<ContentFocus | null>(null);
  const jump = ownFocus && (!focus || ownFocus.key > focus.key) ? ownFocus : focus;

  return (
    <div className="@container">
      {showSlide ? (
        <WriteScripts plan={plan} label={strategy.label} onStart={() => setSliding(true)} onWrite={onWriteScripts} onSettled={() => setSliding(false)} />
      ) : (
        <>
          <ContentChecklist
            scripts={scripts}
            plan={plan}
            onSetStatus={onSetStatus}
            onOpenScript={(id) => setOwnFocus({ script: id, key: Date.now() })}
            onOpenDay={onOpenDay}
          />
          <div className="mt-8">
            <Scripts
              scripts={scripts}
              plan={plan}
              focus={jump}
              onAskAbout={onAskAbout}
              onOpenDay={onOpenDay}
              onWriteCaptions={onWriteCaptions}
              onLoadHooks={onLoadHooks}
              onUseHook={onUseHook}
              onSetStatus={onSetStatus}
            />
          </div>
        </>
      )}

      <ProfileScoreCard score={strategy.message.profileScore} onScore={onScoreProfile} />

      <ToolCards preview={preview} onOpen={onOpenTool} />

      {children}
    </div>
  );
}

// ─── Before the scripts: slide to write them ───

function WriteScripts({
  plan,
  label: planLabel,
  onStart,
  onWrite,
  onSettled,
}: {
  plan: StrategyPlan;
  label: string;
  onStart: () => void;
  onWrite: () => Promise<unknown>;
  onSettled: () => void;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(340);
  const [writing, setWriting] = useState(false);
  useEffect(() => {
    const el = wrap.current;
    if (!el) return;
    const fit = () => setWidth(Math.max(240, Math.min(360, el.clientWidth)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const videoDays = plan.days.filter((d) => VIDEO_DAY.test(d.task));

  return (
    <motion.section {...rise(0)} aria-labelledby="scripts-title" className={`${card} p-6 sm:p-8`}>
      <div className="grid gap-8 @4xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] @4xl:gap-12 items-center">
        <div className="min-w-0">
          <h2 id="scripts-title" className={`${display} text-[24px] leading-tight font-semibold text-ink`}>
            Scripts for your {planLabel}
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-soft max-w-[52ch]">
            Loopy writes 4 to 6 Reels for this plan, ready to film on your phone today.
            {videoDays.length > 0 && (
              <>
                {" "}
                {videoDays.length === 1 ? "One day" : `${videoDays.length} days`} of your plan call for a video:{" "}
                <span className="text-body">{videoDays.map((d) => dayShort(d.day)).join(", ")}</span>.
              </>
            )}
          </p>
          <div ref={wrap} className="mt-7 w-full max-w-[360px]">
            <SlideCommit
              label="Slide to write my scripts"
              doneLabel="Scripts ready"
              errorLabel="Couldn't write them"
              onConfirm={() => {
                onStart();
                setWriting(true);
                return onWrite().finally(() => setWriting(false));
              }}
              onDone={onSettled}
              onError={(reason) => {
                onSettled();
                toast("Couldn't write the scripts", {
                  description: reason instanceof Error ? reason.message : "Please slide again in a moment.",
                  tone: "error",
                });
              }}
              width={width}
              height={56}
              radius={999}
              holdMs={900}
              trackColor="var(--c-field)"
              handleColor="var(--c-ink)"
              successColor={LINE.green}
              dangerColor="var(--c-danger)"
            />
          </div>
          {writing && (
            <div className="mt-4">
              <p className="text-[14px] font-medium text-ink">Loopy is writing your scripts…</p>
              <SlowNote className="mt-1" />
            </div>
          )}
        </div>

        {/* What every script holds, in the colours the scripts use */}
        <dl className="space-y-1.5">
          {(
            [
              ["opening", "The first 3 seconds", "The words and the shot that stop the scroll"],
              ["say", "What to say", "Every word, start to end, in your brand's voice"],
              ["film", "What to film", "The shots, in order, on a phone"],
              ["screen", "On-screen text", "For people watching with the sound off"],
              ["cta", "Call to action", "Where viewers go next to buy or message you"],
            ] as const
          ).map(([part, term, def], i) => {
            const { Icon, tone } = SCRIPT_PART[part];
            return (
              <motion.div
                key={term}
                initial={{ opacity: 0, x: 8 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.3, ease: EASE_OUT, delay: 0.2 + i * 0.06 }}
                className="grid grid-cols-[18px_minmax(0,1fr)] gap-x-3 rounded-[8px] px-4 py-3"
                style={{ background: tone ? TINT[tone] : "var(--c-raised)" }}
              >
                <Icon className="w-[18px] h-[18px] mt-[2px]" style={{ color: tone ? MARK[tone] : "var(--c-soft)" }} aria-hidden="true" />
                <div>
                  <dt className="text-[15px] font-semibold" style={{ color: tone ? MARK[tone] : "var(--c-body)" }}>
                    {term}
                  </dt>
                  <dd className="mt-0.5 text-[14px] leading-snug text-soft">{def}</dd>
                </div>
              </motion.div>
            );
          })}
        </dl>
      </div>
    </motion.section>
  );
}

// ─── The scripts ───

function Scripts({
  scripts,
  plan,
  focus,
  onAskAbout,
  onOpenDay,
  onWriteCaptions,
  onLoadHooks,
  onUseHook,
  onSetStatus,
}: {
  scripts: VideoScript[];
  plan: StrategyPlan;
  focus: ContentFocus | null;
  onAskAbout: (prompt: string) => void;
  onOpenDay: (day: number) => void;
  onWriteCaptions: () => Promise<unknown>;
  onLoadHooks: (scriptId: string) => Promise<unknown>;
  onUseHook: (scriptId: string, index: number) => Promise<unknown>;
  onSetStatus: (scriptId: string, status: ScriptStatus) => void;
}) {
  const [copied, setCopied] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  // A jump here lights up the script asked for.
  const [seenFocus, setSeenFocus] = useState<number | null>(null);
  if (focus && focus.key !== seenFocus) {
    setSeenFocus(focus.key);
    setFlash(focus.script);
  }
  useEffect(() => {
    if (!focus) return;
    const id = focus.script;
    const scroll = window.setTimeout(() => document.getElementById(`script-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }), 120);
    const clear = window.setTimeout(() => setFlash((f) => (f === id ? null : f)), 1900);
    return () => {
      window.clearTimeout(scroll);
      window.clearTimeout(clear);
    };
  }, [focus]);

  const [captionsState, setCaptionsState] = useState<ProgressState | "error">("idle");
  const missingCaptions = scripts.filter((s) => !s.caption).length;
  const writeCaptions = async () => {
    setCaptionsState("busy");
    try {
      await onWriteCaptions();
      // The button shows its tick before the row goes
      setCaptionsState("done");
      window.setTimeout(() => setCaptionsState("idle"), 900);
    } catch {
      setCaptionsState("error");
    }
  };
  // "Tuesday", or "Tuesday, video 1 of 2" when the plan puts two videos on one day
  const dayLabels = scriptDayLabels(scripts, plan);

  const copy = async (s: VideoScript) => {
    try {
      await navigator.clipboard.writeText(scriptText(s));
      setCopied(s.id);
      window.setTimeout(() => setCopied((c) => (c === s.id ? null : c)), 1800);
      toast("Script copied", { description: "Paste it into your notes or send it to whoever is filming." });
    } catch {
      toast("Couldn't copy", { description: "Your browser blocked the clipboard. Select the text and copy it instead.", tone: "error" });
    }
  };

  return (
    <section aria-labelledby="scripts-title">
      <h2 id="scripts-title" className={sectionTitle}>
        {scripts.length} scripts, ready to film
      </h2>

      {/* Scripts written before captions came with them get theirs in one go */}
      {(missingCaptions > 0 || captionsState === "done") && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[12px] bg-surface px-5 py-3.5">
          <p className="text-[15px] text-soft">
            {captionsState === "error"
              ? "Couldn't write the captions just now."
              : captionsState === "done"
                ? "Every script has its caption."
                : missingCaptions === scripts.length
                  ? "These scripts were written before captions came with them."
                  : `${missingCaptions} of these scripts ${missingCaptions === 1 ? "has" : "have"} no caption yet.`}
          </p>
          <ProgressButton
            state={captionsState === "error" ? "idle" : captionsState}
            label={captionsState === "error" ? "Try again" : "Write the captions"}
            busyLabel="Writing the captions…"
            doneLabel="Captions written"
            icon={<TextQuote className="w-4 h-4 text-soft" aria-hidden="true" />}
            onClick={writeCaptions}
            seconds={15}
          />
          {captionsState === "busy" && <SlowNote className="basis-full" />}
        </div>
      )}

      {/* Cards keep their own height: opening a caption or the hook lab in one doesn't stretch its neighbour */}
      <motion.div layout className="mt-4 grid gap-4 @3xl:grid-cols-2 items-start">
        <AnimatePresence mode="popLayout" initial={true}>
          {scripts.map((s, i) => (
            <motion.article
              key={s.id}
              id={`script-${s.id}`}
              layout
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
              transition={{ duration: 0.4, ease: EASE_OUT, delay: Math.min(i, 5) * 0.06 }}
              className={`${card} flex flex-col p-5 sm:p-6 scroll-mt-32 transition-shadow duration-500`}
              style={flash === s.id ? { boxShadow: `inset 0 0 0 2px ${LINE.pink}` } : undefined}
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="mr-auto text-[14px] text-soft">
                  {SCRIPT_FORMAT}, {s.length.toLowerCase()}
                </span>
                {s.day && dayLabels[s.id] && (
                  <button
                    type="button"
                    onClick={() => onOpenDay(s.day! - 1)}
                    className="shrink-0 h-7 px-2.5 rounded-full bg-field hover:bg-hover text-[13px] font-medium text-body transition-colors cursor-pointer"
                    title={`Open ${dayLabels[s.id].split(",")[0]} in Strategy`}
                  >
                    {dayLabels[s.id]}
                  </button>
                )}
                <StatusPicker status={statusOf(s)} title={s.title} onChange={(st) => onSetStatus(s.id, st)} />
              </div>
              <h3 className={`${display} mt-2.5 text-[20px] leading-[1.25] font-semibold text-ink text-balance`}>{s.title}</h3>

              <div className="mt-4 space-y-2">
                <Part part="opening" name="First 3 seconds">
                  <p className="text-[17px] leading-snug font-semibold text-ink text-pretty">{s.hook}</p>
                  {s.openingShot && <p className="mt-1.5 text-[14px] leading-relaxed text-body text-pretty">{s.openingShot}</p>}
                  <HookLab options={s.hookOptions} onLoad={() => onLoadHooks(s.id)} onUse={(i) => onUseHook(s.id, i)} />
                </Part>
                <Part part="say" name="What to say">
                  <p className="text-[15px] leading-[1.65] text-ink whitespace-pre-line text-pretty">{s.say}</p>
                </Part>
                {s.film && (
                  <Part part="film" name="What to film">
                    <ol className="space-y-1">
                      {s.film
                        .split("\n")
                        .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
                        .filter(Boolean)
                        .map((line, li) => (
                          <li key={li} className="flex gap-2 text-[15px] leading-relaxed text-body">
                            <span className="w-5 shrink-0 text-muted tabular-nums">{li + 1}.</span>
                            <span className="min-w-0 text-pretty">{line}</span>
                          </li>
                        ))}
                    </ol>
                  </Part>
                )}
                {s.onScreenText && (
                  <Part part="screen" name="On-screen text">
                    {/* Set like the caption sticker it becomes */}
                    <p className="inline-block rounded-[8px] bg-ink px-2.5 py-1 text-[15px] font-semibold text-page">{s.onScreenText}</p>
                  </Part>
                )}
                {s.caption && (
                  <Part part="caption" name="Caption">
                    <CaptionBlock caption={s.caption} />
                  </Part>
                )}
                {s.cta && (
                  <Part part="cta" name="Call to action">
                    <p className="text-[15px] leading-relaxed text-ink text-pretty">{s.cta}</p>
                  </Part>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                <button type="button" onClick={() => copy(s)} className={SECONDARY_INLINE}>
                  {copied === s.id ? <MiniTick size={16} /> : <Copy className="w-4 h-4 text-soft" aria-hidden="true" />}
                  {copied === s.id ? "Copied" : "Copy script"}
                </button>
                <button
                  type="button"
                  onClick={() => onAskAbout(`About the script "${s.title}": `)}
                  className="h-10 px-3 text-[14px] font-medium text-soft hover:text-ink underline-offset-4 hover:underline cursor-pointer"
                >
                  Ask about this script
                </button>
              </div>
            </motion.article>
          ))}
        </AnimatePresence>
      </motion.div>
    </section>
  );
}

/** One part of a script: its icon and name, then the words. The three to get right on camera sit on their colour. */
function Part({ part, name, children }: { part: keyof typeof SCRIPT_PART; name: string; children: ReactNode }) {
  const { Icon, tone } = SCRIPT_PART[part];
  return (
    <div className={`rounded-[8px] px-4 ${tone ? "py-3.5" : "py-2"}`} style={tone ? { background: TINT[tone] } : undefined}>
      <h4 className="flex items-center gap-2 text-[14px] font-semibold" style={{ color: tone ? MARK[tone] : "var(--c-soft)" }}>
        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
        {name}
      </h4>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}
