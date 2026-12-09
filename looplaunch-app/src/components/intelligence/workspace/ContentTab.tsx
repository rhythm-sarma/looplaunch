"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, LayoutGroup, motion } from "motion/react";
import { Clock, Copy, Hash, Newspaper, PlayCircle } from "lucide-react";
import { dayShort, scriptDayLabels, scriptText, type StrategyRef } from "@/lib/intelligence/plan";
import type { ContentTool, StrategyPlan, VideoScript } from "@/lib/intelligence/types";
import SlideCommit from "@/components/reactbits/SlideCommit";
import { MiniTick } from "@/components/ui/MiniTick";
import { SECONDARY_INLINE } from "@/components/ui/fields";
import { toast } from "@/lib/toast";
import { EASE_OUT, rise } from "./tabs";
import { CaptionBlock, HookLab, ProfileScoreCard } from "./InstagramTools";

const PURPLE = "#8B5CF6"; // taste-skill-ignore: the brand purple, kept on purpose (data marks only)
const card = "rounded-[20px] bg-[#111114]";
const label = "text-[13px] text-[#8B8B94]";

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
  onOpenTool: (tool: ContentTool) => void;
  onOpenDay: (day: number) => void;
  /** Captions for scripts written before captions came with them (one call for all) */
  onWriteCaptions: () => Promise<unknown>;
  /** The hook lab for one script (one call, then saved) */
  onLoadHooks: (scriptId: string) => Promise<unknown>;
  onUseHook: (scriptId: string, index: number) => Promise<unknown>;
  onScoreProfile: (text: string, images: Blob[]) => Promise<unknown>;
  /** The tab's own questions, under the scripts */
  children: ReactNode;
}

const PLURAL: Record<string, string> = { Reel: "Reels", Short: "Shorts", TikTok: "TikToks", Story: "Stories" };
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
  onOpenDay,
  onWriteCaptions,
  onLoadHooks,
  onUseHook,
  onScoreProfile,
  children,
}: ContentTabProps) {
  const scripts = strategy.message.scripts ?? [];
  // The slider keeps its "done" moment before the cards take its place.
  const [sliding, setSliding] = useState(false);
  const showSlide = scripts.length === 0 || sliding;

  return (
    <div className="@container">
      {showSlide ? (
        <WriteScripts plan={plan} label={strategy.label} onStart={() => setSliding(true)} onWrite={onWriteScripts} onSettled={() => setSliding(false)} />
      ) : (
        <Scripts
          scripts={scripts}
          plan={plan}
          focus={focus}
          onAskAbout={onAskAbout}
          onOpenDay={onOpenDay}
          onWriteCaptions={onWriteCaptions}
          onLoadHooks={onLoadHooks}
          onUseHook={onUseHook}
        />
      )}

      <ProfileScoreCard score={strategy.message.profileScore} onScore={onScoreProfile} />

      <motion.section {...rise(2)} aria-labelledby="tools-title" className={`${card} mt-4 p-5 sm:p-6`}>
        <h2 id="tools-title" className="text-[16px] font-semibold text-[#F4F4F5]">
          More for your posts
        </h2>
        <p className="mt-0.5 text-[14px] text-[#B4B4BC]">From Google searches about your market.</p>
        <div className="mt-4 grid gap-2 @2xl:grid-cols-2 @5xl:grid-cols-4">
          {(
            [
              ["time", Clock, "Best time to post", "When your buyers are searching"],
              ["videos", PlayCircle, "Videos to learn from", "What already works in your market"],
              ["news", Newspaper, "News to post about", "Stories your buyers care about now"],
              ["keywords", Hash, "Words people search", "For captions and hashtags"],
            ] as const
          ).map(([tool, Icon, title, detail]) => (
            <button
              key={tool}
              type="button"
              onClick={() => onOpenTool(tool)}
              className="group flex items-start gap-3 rounded-[14px] bg-[#17171B] hover:bg-[#1F1F24] px-4 py-3 text-left transition-colors cursor-pointer active:scale-[0.99]"
            >
              <Icon className="w-4 h-4 mt-0.5 shrink-0 text-[#8B8B94] group-hover:text-[#D4D4D8] transition-colors" aria-hidden="true" />
              <span className="min-w-0">
                <span className="block text-[14px] font-medium text-[#F4F4F5]">{title}</span>
                <span className="block text-[13px] text-[#8B8B94]">{detail}</span>
              </span>
            </button>
          ))}
        </div>
      </motion.section>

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
          <h2 id="scripts-title" className="text-[22px] leading-tight font-semibold tracking-[-0.01em] text-[#F4F4F5]">
            Scripts for your {planLabel}
          </h2>
          <p className="mt-2 text-[15px] leading-relaxed text-[#B4B4BC] max-w-[52ch]">
            Loopy writes 4 to 6 short videos for this plan, ready to film on your phone today.
            {videoDays.length > 0 && (
              <>
                {" "}
                {videoDays.length === 1 ? "One day" : `${videoDays.length} days`} of your plan call for a video:{" "}
                <span className="text-[#D4D4D8]">{videoDays.map((d) => dayShort(d.day)).join(", ")}</span>.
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
                return onWrite();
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
              trackColor="#1C1C21"
              handleColor="#F4F4F5"
              successColor={PURPLE}
              dangerColor="#F87171"
            />
          </div>
        </div>

        {/* What every script holds */}
        <dl className="rounded-[16px] bg-[#17171B] px-5 py-2">
          {(
            [
              ["The first 3 seconds", "The words and the shot that stop the scroll"],
              ["What to say", "Every word, start to end, in your brand's voice"],
              ["What to film", "The shots, in order, on a phone"],
              ["On-screen text", "For people watching with the sound off"],
              ["Call to action", "Where viewers go next to buy or message you"],
            ] as const
          ).map(([term, def], i) => (
            <motion.div
              key={term}
              initial={{ opacity: 0, x: 8 }}
              animate={{ opacity: 1, x: 0 }}
              transition={{ duration: 0.3, ease: EASE_OUT, delay: 0.2 + i * 0.06 }}
              className="py-3 border-t border-[#232329] first:border-t-0"
            >
              <dt className="text-[14px] font-medium text-[#F4F4F5]">{term}</dt>
              <dd className="mt-0.5 text-[13px] text-[#8B8B94]">{def}</dd>
            </motion.div>
          ))}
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
}: {
  scripts: VideoScript[];
  plan: StrategyPlan;
  focus: ContentFocus | null;
  onAskAbout: (prompt: string) => void;
  onOpenDay: (day: number) => void;
  onWriteCaptions: () => Promise<unknown>;
  onLoadHooks: (scriptId: string) => Promise<unknown>;
  onUseHook: (scriptId: string, index: number) => Promise<unknown>;
}) {
  const formats = [...new Set(scripts.map((s) => s.format))];
  const [filter, setFilter] = useState<string>("All");
  const [copied, setCopied] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  // A jump here shows every script, then lights up the one asked for.
  const [seenFocus, setSeenFocus] = useState<number | null>(null);
  if (focus && focus.key !== seenFocus) {
    setSeenFocus(focus.key);
    setFilter("All");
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

  const shown = filter === "All" ? scripts : scripts.filter((s) => s.format === filter);
  const [captionsState, setCaptionsState] = useState<"idle" | "loading" | "error">("idle");
  const missingCaptions = scripts.filter((s) => !s.caption).length;
  const writeCaptions = async () => {
    setCaptionsState("loading");
    try {
      await onWriteCaptions();
      setCaptionsState("idle");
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="scripts-title" className="text-[16px] font-semibold text-[#F4F4F5]">
          {scripts.length} scripts, ready to film
        </h2>
        {formats.length > 1 && (
          <LayoutGroup id="script-filter">
            <div role="group" aria-label="Show" className="flex gap-1 p-1 rounded-full bg-[#17171B]">
              {["All", ...formats].map((f) => {
                const count = f === "All" ? scripts.length : scripts.filter((s) => s.format === f).length;
                const active = filter === f;
                return (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setFilter(f)}
                    className={`relative h-8 px-3.5 rounded-full text-[13px] font-medium transition-colors cursor-pointer ${active ? "text-[#09090B]" : "text-[#B4B4BC] hover:text-[#F4F4F5]"}`}
                  >
                    {active && (
                      <motion.span layoutId="script-filter-pill" transition={{ type: "spring", stiffness: 500, damping: 40 }} className="absolute inset-0 rounded-full bg-[#F4F4F5]" aria-hidden="true" />
                    )}
                    <span className="relative">
                      {f === "All" ? "All" : PLURAL[f] ?? f} <span className="tabular-nums opacity-70">{count}</span>
                    </span>
                  </button>
                );
              })}
            </div>
          </LayoutGroup>
        )}
      </div>

      {/* Scripts written before captions came with them get theirs in one go */}
      {missingCaptions > 0 && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-[#111114] px-4 py-3">
          <p className="text-[14px] text-[#B4B4BC]">
            {captionsState === "error"
              ? "Couldn't write the captions just now."
              : missingCaptions === scripts.length
                ? "These scripts were written before captions came with them."
                : `${missingCaptions} of these scripts ${missingCaptions === 1 ? "has" : "have"} no caption yet.`}
          </p>
          <button type="button" onClick={writeCaptions} disabled={captionsState === "loading"} className={`${SECONDARY_INLINE} h-9 disabled:cursor-progress`}>
            {captionsState === "loading" && <span className="w-4 h-4 border-2 border-[#B4B4BC] border-t-transparent rounded-full animate-spin" aria-hidden="true" />}
            {captionsState === "loading" ? "Writing the captions…" : captionsState === "error" ? "Try again" : "Write the captions"}
          </button>
        </div>
      )}

      {/* Cards keep their own height: opening a caption or the hook lab in one doesn't stretch its neighbour */}
      <motion.div layout className="mt-4 grid gap-4 @3xl:grid-cols-2 items-start">
        <AnimatePresence mode="popLayout" initial={true}>
          {shown.map((s, i) => (
            <motion.article
              key={s.id}
              id={`script-${s.id}`}
              layout
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.97, transition: { duration: 0.15 } }}
              transition={{ duration: 0.4, ease: EASE_OUT, delay: Math.min(i, 5) * 0.06 }}
              className={`${card} flex flex-col p-5 sm:p-6 scroll-mt-32 transition-shadow duration-500`}
              style={flash === s.id ? { boxShadow: `inset 0 0 0 1.5px ${PURPLE}` } : undefined}
            >
              <div className="flex items-center justify-between gap-3">
                <span className={label}>
                  {s.format}, {s.length.toLowerCase()}
                </span>
                {s.day && dayLabels[s.id] && (
                  <button
                    type="button"
                    onClick={() => onOpenDay(s.day! - 1)}
                    className="shrink-0 h-6 px-2.5 rounded-full bg-[#1C1C21] hover:bg-[#232329] text-[12px] font-medium text-[#D4D4D8] transition-colors cursor-pointer"
                    title={`Open ${dayLabels[s.id].split(",")[0]} in Strategy`}
                  >
                    {dayLabels[s.id]}
                  </button>
                )}
              </div>
              <h3 className="mt-2 text-[18px] leading-snug font-semibold text-[#F4F4F5]">{s.title}</h3>

              <div className="mt-4 rounded-[14px] bg-[#17171B] p-4">
                <p className={label}>First 3 seconds</p>
                <p className="mt-1 text-[16px] leading-snug font-medium text-[#F4F4F5]">{s.hook}</p>
                {s.openingShot && <p className="mt-1.5 text-[14px] leading-relaxed text-[#B4B4BC]">{s.openingShot}</p>}
                <HookLab options={s.hookOptions} onLoad={() => onLoadHooks(s.id)} onUse={(i) => onUseHook(s.id, i)} />
              </div>

              <div className="mt-4">
                <p className={label}>What to say</p>
                <p className="mt-1 text-[15px] leading-relaxed text-[#D4D4D8] whitespace-pre-line">{s.say}</p>
              </div>

              {s.film && (
                <div className="mt-4">
                  <p className={label}>What to film</p>
                  <ol className="mt-1 space-y-1">
                    {s.film
                      .split("\n")
                      .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
                      .filter(Boolean)
                      .map((line, li) => (
                        <li key={li} className="flex gap-2.5 text-[14px] leading-relaxed text-[#D4D4D8]">
                          <span className="w-4 shrink-0 text-right text-[13px] text-[#8B8B94] tabular-nums">{li + 1}.</span>
                          <span className="min-w-0">{line}</span>
                        </li>
                      ))}
                  </ol>
                </div>
              )}

              {s.onScreenText && (
                <div className="mt-4">
                  <p className={label}>On-screen text</p>
                  {/* Set like the caption sticker it becomes */}
                  <p className="mt-1.5 inline-block rounded-lg bg-[#F4F4F5] px-2.5 py-1 text-[15px] font-semibold text-[#09090B]">{s.onScreenText}</p>
                </div>
              )}

              {s.caption && <CaptionBlock caption={s.caption} />}

              <div className="mt-auto pt-5">
                <div className="pt-4 border-t border-[#1C1C21]">
                  {s.cta && (
                    <p className="text-[14px] leading-relaxed text-[#B4B4BC]">
                      <span className="text-[#D4D4D8] font-medium">Call to action: </span>
                      {s.cta}
                    </p>
                  )}
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <button type="button" onClick={() => copy(s)} className={`${SECONDARY_INLINE} h-9`}>
                      {copied === s.id ? <MiniTick size={16} /> : <Copy className="w-4 h-4 text-[#B4B4BC]" aria-hidden="true" />}
                      {copied === s.id ? "Copied" : "Copy script"}
                    </button>
                    <button
                      type="button"
                      onClick={() => onAskAbout(`About the script "${s.title}": `)}
                      className="h-9 px-3 text-[14px] font-medium text-[#B4B4BC] hover:text-[#F4F4F5] underline-offset-4 hover:underline cursor-pointer"
                    >
                      Ask about this script
                    </button>
                  </div>
                </div>
              </div>
            </motion.article>
          ))}
        </AnimatePresence>
      </motion.div>
    </section>
  );
}
