"use client";

import { useEffect, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, Clapperboard, RotateCcw } from "lucide-react";
import { dayName, dayShort, nextDayIndex, type StrategyRef } from "@/lib/intelligence/plan";
import type { PlanDay, StrategyPlan, VideoScript } from "@/lib/intelligence/types";
import SpringCheck from "@/components/reactbits/SpringCheck";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { PRIMARY_INLINE, SECONDARY_INLINE } from "@/components/ui/fields";
import { MarkdownContent } from "../MarkdownContent";
import { AnswerBasis } from "./AnswerBasis";
import { EASE_OUT, rise } from "./tabs";

const PURPLE = "#8B5CF6"; // taste-skill-ignore: the brand purple, kept on purpose (data marks only)

export interface StrategyFocus {
  day?: number;
  section?: number;
  /** Changes on every jump, so the same day can be jumped to twice */
  key: number;
}

interface StrategyTabProps {
  strategy: StrategyRef;
  plan: StrategyPlan;
  /** Loopy is laying out this plan right now, or couldn't */
  planState?: "loading" | "error";
  onRetryPlan: () => void;
  onToggleDay: (day: number, done: boolean) => void;
  scripts?: VideoScript[];
  onOpenScript: (id: string) => void;
  /** Starts a question in the bar */
  onAskAbout: (prompt: string) => void;
  /** A jump here from the mind map */
  focus: StrategyFocus | null;
  /** The tab's own questions, under the plan */
  children: ReactNode;
}

const card = "rounded-[20px] bg-[#111114]";
const h2 = "text-[16px] font-semibold text-[#F4F4F5]";

/** A flat grey bar at the size of the text it stands in for, while Loopy lays the plan out. */
const Bar = ({ w, h = 14 }: { w: string; h?: number }) => <span className="block rounded-md bg-[#1C1C21]" style={{ width: w, height: h }} aria-hidden="true" />;

/**
 * The Strategy tab: the plan to work through. The big idea and the week first (the week strip is
 * this page's own element: seven days filling purple as they're done), then each day's steps,
 * what to track, what to stop and start, the strategy's parts, and the strategy as written.
 */
export function StrategyTab({
  strategy,
  plan,
  planState,
  onRetryPlan,
  onToggleDay,
  scripts,
  onOpenScript,
  onAskAbout,
  focus,
  children,
}: StrategyTabProps) {
  const done = new Set(strategy.message.doneDays ?? []);
  const next = nextDayIndex(plan, strategy.message.doneDays);
  const [openDay, setOpenDay] = useState<number | null>(null);
  const [showFull, setShowFull] = useState(false);
  const [flash, setFlash] = useState<string | null>(null);
  const loading = planState === "loading";

  const reveal = (id: string) => {
    setFlash(id);
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "center" }), 60);
    window.setTimeout(() => setFlash((f) => (f === id ? null : f)), 1800);
  };
  const openDayRow = (i: number) => {
    setOpenDay(i);
    reveal(`day-${i}`);
  };

  // A jump from the mind map opens the day (or finds the section) it points at, and lights it up.
  const focusId = focus ? (focus.day !== undefined ? `day-${focus.day}` : `strategy-part-${focus.section ?? 0}`) : null;
  const [seenFocus, setSeenFocus] = useState<number | null>(null);
  if (focus && focusId && focus.key !== seenFocus) {
    setSeenFocus(focus.key);
    if (focus.day !== undefined) setOpenDay(focus.day);
    setFlash(focusId);
  }
  useEffect(() => {
    if (!focusId) return;
    const scroll = window.setTimeout(() => document.getElementById(focusId)?.scrollIntoView({ behavior: "smooth", block: "center" }), 80);
    const clear = window.setTimeout(() => setFlash((f) => (f === focusId ? null : f)), 1800);
    return () => {
      window.clearTimeout(scroll);
      window.clearTimeout(clear);
    };
  }, [focus?.key, focusId]);

  const scriptsFor = (dayIndex: number) => scripts?.filter((s) => s.day === dayIndex + 1) ?? [];
  const doneCount = plan.days.filter((_, i) => done.has(i)).length;
  const track = (plan.northStar || plan.killSignal || loading) && (
    <TrackCard plan={plan} loading={loading} />
  );
  const stopStart = (plan.stop.length > 0 || plan.start.length > 0) && <StopStartCard plan={plan} />;

  return (
    <div className="@container">
      {planState && (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[16px] bg-[#111114] px-4 py-3 text-[14px] text-[#B4B4BC]"
        >
          {loading ? (
            <LatticeLoader label="Loopy is laying out your plan, day by day" pattern="orbit" fontSize={14} />
          ) : (
            <>
              <span>Couldn&apos;t lay out your plan just now, so it&apos;s shown as Loopy wrote it.</span>
              <button type="button" onClick={onRetryPlan} className="inline-flex items-center gap-1.5 text-[#F4F4F5] font-medium hover:underline underline-offset-4 cursor-pointer">
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Try again
              </button>
            </>
          )}
        </div>
      )}

      <div className="grid gap-4 @5xl:grid-cols-[minmax(0,1fr)_340px] @5xl:gap-6 items-start">
        <div className="min-w-0 space-y-4">
          {/* The big idea */}
          {plan.bigIdea ? (
            <motion.section {...rise(0)} aria-labelledby="big-idea" className="px-1 pt-1 pb-3">
              <p id="big-idea" className="text-[14px] text-[#8B8B94]">
                Big idea
              </p>
              <p className="mt-2 text-[26px] sm:text-[28px] leading-[1.15] font-semibold tracking-[-0.02em] text-[#F4F4F5] [text-wrap:balance] max-w-[30ch]">
                {plan.bigIdea.line}
              </p>
              {plan.bigIdea.detail && <p className="mt-3 text-[16px] leading-relaxed text-[#B4B4BC] max-w-[62ch]">{plan.bigIdea.detail}</p>}
            </motion.section>
          ) : (
            loading && (
              <div className="px-1 pt-1 pb-3 space-y-3" aria-hidden="true">
                <Bar w="72px" />
                <Bar w="min(420px, 80%)" h={28} />
                <Bar w="min(560px, 95%)" />
              </div>
            )
          )}

          {/* The week */}
          {plan.days.length > 0 && (
            <motion.section {...rise(1)} aria-labelledby="week-title" className={`${card} p-5 sm:p-6`}>
              <div className="flex items-baseline justify-between gap-3">
                <h2 id="week-title" className={h2}>
                  Your {plan.days.length} days
                </h2>
                <p className="text-[14px] text-[#B4B4BC] tabular-nums">
                  <span className="text-[#F4F4F5] font-medium">{doneCount}</span> of {plan.days.length} done
                </p>
              </div>
              <div className="mt-3 h-1 rounded-full bg-[#1C1C21] overflow-hidden" aria-hidden="true">
                <motion.div
                  className="h-full rounded-full origin-left"
                  style={{ background: PURPLE }}
                  initial={{ scaleX: 0 }}
                  animate={{ scaleX: doneCount / plan.days.length }}
                  transition={{ type: "spring", stiffness: 140, damping: 22 }}
                />
              </div>
              <WeekStrip days={plan.days} done={done} next={next} onOpen={openDayRow} />
              <NextUp
                plan={plan}
                next={next}
                onStart={() => openDayRow(next)}
                onAskNext={() => onAskAbout(`I've finished all ${plan.days.length} days. What worked best: `)}
              />
            </motion.section>
          )}

          {track && <div className="@5xl:hidden">{track}</div>}

          {/* Day by day */}
          {plan.days.length > 0 && (
            <motion.section {...rise(2)} aria-labelledby="days-title" className={card}>
              <div className="flex items-baseline justify-between gap-3 px-5 sm:px-6 pt-5 pb-2">
                <h2 id="days-title" className={h2}>
                  Day by day
                </h2>
                <p className="text-[13px] text-[#8B8B94]">Tick a day when it&apos;s done</p>
              </div>
              <ol>
                {plan.days.map((d, i) => (
                  <DayRow
                    key={d.day}
                    day={d}
                    index={i}
                    done={done.has(i)}
                    open={openDay === i}
                    flash={flash === `day-${i}`}
                    loadingSteps={loading}
                    scripts={scriptsFor(i)}
                    onToggleOpen={() => setOpenDay(openDay === i ? null : i)}
                    onToggleDone={(v) => onToggleDay(i, v)}
                    onOpenScript={onOpenScript}
                    onAskAbout={onAskAbout}
                  />
                ))}
              </ol>
            </motion.section>
          )}

          {stopStart}

          {/* The strategy's parts */}
          {plan.sections.length > 0 && (
            <motion.section {...rise(3)} aria-labelledby="parts-title" className={card}>
              <h2 id="parts-title" className={`${h2} px-5 sm:px-6 pt-5 pb-1`}>
                The strategy
              </h2>
              <div>
                {plan.sections.map((s, i) => (
                  <div
                    key={s.title}
                    id={`strategy-part-${i}`}
                    className={`grid gap-1 @2xl:grid-cols-[170px_minmax(0,1fr)] @2xl:gap-6 px-5 sm:px-6 py-4 border-t border-[#1C1C21] first:border-t-0 scroll-mt-32 transition-colors duration-700 ${
                      flash === `strategy-part-${i}` ? "bg-[#17171B]" : ""
                    }`}
                  >
                    <h3 className="text-[15px] font-semibold text-[#F4F4F5]">{s.title}</h3>
                    <MarkdownContent content={s.body} className="text-[15px] leading-relaxed" />
                  </div>
                ))}
              </div>
            </motion.section>
          )}

          {/* The strategy as Loopy wrote it: nothing in it is lost */}
          <motion.section {...rise(4)} className={card}>
            <button
              type="button"
              onClick={() => setShowFull((s) => !s)}
              aria-expanded={showFull}
              className="w-full flex items-center justify-between gap-3 px-5 sm:px-6 py-4 text-left cursor-pointer group"
            >
              <span>
                <span className={`block ${h2}`}>Your {strategy.label}, as Loopy wrote it</span>
                <span className="block mt-0.5 text-[14px] text-[#B4B4BC]">The whole strategy, with what it&apos;s based on.</span>
              </span>
              <ChevronDown className={`w-5 h-5 text-[#8B8B94] shrink-0 transition-transform duration-200 group-hover:text-[#F4F4F5] ${showFull ? "rotate-180" : ""}`} aria-hidden="true" />
            </button>
            <AnimatePresence initial={false}>
              {showFull && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.3, ease: EASE_OUT }}
                  className="overflow-hidden"
                >
                  <div className="px-5 sm:px-6 pb-6 border-t border-[#1C1C21] pt-5">
                    <MarkdownContent content={strategy.message.content} />
                    <AnswerBasis message={strategy.message} />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </motion.section>
        </div>

        {/* Beside the plan on wide screens, staying in view: the number to grow and when to change course */}
        {track && (
          <motion.aside {...rise(2)} className="hidden @5xl:block sticky top-[124px]">
            {track}
          </motion.aside>
        )}
      </div>

      {children}
    </div>
  );
}

// ─── The week ───

function WeekStrip({ days, done, next, onOpen }: { days: PlanDay[]; done: Set<number>; next: number; onOpen: (i: number) => void }) {
  return (
    <ol className="mt-5 grid grid-cols-7 gap-1.5 @2xl:gap-2" aria-label="The week">
      {days.map((d, i) => {
        const isDone = done.has(i);
        const isNext = i === next;
        return (
          <motion.li
            key={d.day}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.36, ease: EASE_OUT, delay: 0.18 + i * 0.045 }}
          >
            <button
              type="button"
              onClick={() => onOpen(i)}
              aria-label={`${dayName(d.day)}: ${d.title}${isDone ? ", done" : isNext ? ", next up" : ""}`}
              className={`relative w-full h-full min-h-14 @2xl:min-h-[112px] rounded-[14px] px-1.5 py-2 @2xl:px-3 @2xl:py-3 text-center @2xl:text-left flex flex-col items-center @2xl:items-stretch cursor-pointer transition-colors duration-200 active:scale-[0.98] ${
                isDone ? "bg-[#1A1530] hover:bg-[#211A3B]" : "bg-[#17171B] hover:bg-[#1F1F24]"
              }`}
              style={isNext ? { boxShadow: `inset 0 0 0 1.5px ${PURPLE}` } : undefined}
            >
              <span className="flex items-center justify-center @2xl:justify-between gap-1 w-full">
                <span className={`text-[12px] @2xl:text-[13px] font-medium ${isDone ? "text-[#C4B5FD]" : isNext ? "text-[#F4F4F5]" : "text-[#8B8B94]"}`}>
                  {dayShort(d.day)}
                </span>
                {d.minutes !== undefined && <span className="hidden @2xl:inline text-[12px] text-[#8B8B94] tabular-nums">{d.minutes}m</span>}
              </span>
              {/* Phones: a tick or the day's number; wider: the day's title */}
              <span className="mt-1 @2xl:hidden h-5 flex items-center justify-center">
                <AnimatePresence initial={false} mode="popLayout">
                  {isDone ? (
                    <motion.span key="tick" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", duration: 0.4, bounce: 0.45 }}>
                      <Tick />
                    </motion.span>
                  ) : (
                    <motion.span key="n" initial={{ opacity: 0 }} animate={{ opacity: 1 }} className="text-[13px] text-[#B4B4BC] tabular-nums">
                      {i + 1}
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
              <span
                className={`hidden @2xl:block mt-2 text-[13px] leading-[1.3] font-medium line-clamp-3 transition-colors duration-300 ${
                  isDone ? "text-[#8B8B94] line-through decoration-[#8B8B94]/70" : "text-[#E4E4E7]"
                }`}
              >
                {d.title}
              </span>
              <AnimatePresence>
                {isDone && (
                  <motion.span
                    initial={{ scale: 0, opacity: 0 }}
                    animate={{ scale: 1, opacity: 1 }}
                    exit={{ scale: 0, opacity: 0 }}
                    transition={{ type: "spring", duration: 0.4, bounce: 0.45 }}
                    className="hidden @2xl:block absolute right-2.5 bottom-2.5"
                  >
                    <Tick />
                  </motion.span>
                )}
              </AnimatePresence>
            </button>
          </motion.li>
        );
      })}
    </ol>
  );
}

const Tick = () => (
  <svg viewBox="0 0 20 20" width={18} height={18} aria-hidden="true">
    <circle cx="10" cy="10" r="9" fill={PURPLE} />
    <path d="M6 10.4 8.7 13 14 7.6" fill="none" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function NextUp({ plan, next, onStart, onAskNext }: { plan: StrategyPlan; next: number; onStart: () => void; onAskNext: () => void }) {
  if (next === -1) {
    return (
      <div className="mt-5 pt-5 border-t border-[#1C1C21] flex flex-col @2xl:flex-row @2xl:items-center justify-between gap-3">
        <p className="text-[15px] text-[#F4F4F5]">
          All {plan.days.length} days done.{" "}
          <span className="text-[#B4B4BC]">Tell Loopy what worked, and it will help you plan your next week.</span>
        </p>
        <button type="button" onClick={onAskNext} className={`${PRIMARY_INLINE} h-9 shrink-0 self-start @2xl:self-auto`}>
          Ask Loopy what&apos;s next
        </button>
      </div>
    );
  }
  const d = plan.days[next];
  return (
    <div className="mt-5 pt-5 border-t border-[#1C1C21] flex flex-col @2xl:flex-row @2xl:items-center justify-between gap-3">
      <div className="min-w-0">
        <p className="text-[13px] text-[#8B8B94]">
          Next up: {dayName(d.day)}
          {d.minutes !== undefined ? `, about ${d.minutes} minutes` : ""}
        </p>
        <p className="mt-0.5 text-[16px] font-medium text-[#F4F4F5] leading-snug">{d.task}</p>
      </div>
      <button type="button" onClick={onStart} className={`${PRIMARY_INLINE} h-9 shrink-0 self-start @2xl:self-auto`}>
        Start day {next + 1}
      </button>
    </div>
  );
}

// ─── Day by day ───

function DayRow({
  day,
  index,
  done,
  open,
  flash,
  loadingSteps,
  scripts,
  onToggleOpen,
  onToggleDone,
  onOpenScript,
  onAskAbout,
}: {
  day: PlanDay;
  index: number;
  done: boolean;
  open: boolean;
  flash: boolean;
  loadingSteps: boolean;
  /** The scripts posted on this day */
  scripts: VideoScript[];
  onToggleOpen: () => void;
  onToggleDone: (done: boolean) => void;
  onOpenScript: (id: string) => void;
  onAskAbout: (prompt: string) => void;
}) {
  return (
    <li id={`day-${index}`} className={`border-t border-[#1C1C21] scroll-mt-32 transition-colors duration-700 ${flash ? "bg-[#17171B]" : ""}`}>
      <div className="flex items-center gap-2 pl-4 sm:pl-5 pr-3 sm:pr-4">
        <SpringCheck
          label=""
          checked={done}
          onChange={onToggleDone}
          ariaLabel={`${dayName(day.day)} done`}
          boxSize={22}
          boxRadius={7}
          fontSize={14}
          color="#D4D4D8"
          fillColor={PURPLE}
          checkColor="#FFFFFF"
          strike="none"
          className="shrink-0 [&>span:last-child]:hidden"
        />
        <button
          type="button"
          onClick={onToggleOpen}
          aria-expanded={open}
          aria-controls={`day-${index}-detail`}
          className="flex-1 min-w-0 flex items-center gap-3 py-3.5 text-left cursor-pointer group"
        >
          <span className="w-9 shrink-0 text-[13px] font-medium text-[#8B8B94]">{dayShort(day.day)}</span>
          <span className="min-w-0 flex-1">
            <span className="relative inline-block max-w-full">
              <span className={`block text-[15px] font-medium transition-colors duration-300 ${done ? "text-[#8B8B94]" : "text-[#F4F4F5] group-hover:text-white"}`}>
                {day.title}
              </span>
              <motion.span
                aria-hidden="true"
                className="absolute left-0 right-0 top-1/2 h-px bg-[#8B8B94] origin-left"
                initial={false}
                animate={{ scaleX: done ? 1 : 0 }}
                transition={{ duration: 0.32, ease: EASE_OUT }}
              />
            </span>
            <span className="hidden @2xl:block truncate text-[13px] text-[#8B8B94]">{day.task}</span>
          </span>
          {day.minutes !== undefined && <span className="shrink-0 text-[13px] text-[#8B8B94] tabular-nums">{day.minutes} min</span>}
          <ChevronDown className={`w-4 h-4 shrink-0 text-[#8B8B94] transition-transform duration-200 group-hover:text-[#F4F4F5] ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </button>
      </div>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            id={`day-${index}-detail`}
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.28, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            <div className="pl-4 sm:pl-[68px] pr-5 sm:pr-6 pb-5">
              <p className="text-[15px] leading-relaxed text-[#D4D4D8]">{day.task}</p>
              {day.steps.length > 0 ? (
                <ol className="mt-3 space-y-2">
                  {day.steps.map((step, si) => (
                    <motion.li
                      key={step}
                      initial={{ opacity: 0, x: -6 }}
                      animate={{ opacity: 1, x: 0 }}
                      transition={{ duration: 0.24, ease: EASE_OUT, delay: 0.06 + si * 0.05 }}
                      className="flex gap-3 text-[14px] leading-relaxed text-[#D4D4D8]"
                    >
                      <span className="w-4 shrink-0 text-right text-[13px] font-medium text-[#8B8B94] tabular-nums">{si + 1}.</span>
                      <span className="min-w-0">{step}</span>
                    </motion.li>
                  ))}
                </ol>
              ) : (
                loadingSteps && (
                  <div className="mt-3 space-y-2" aria-hidden="true">
                    <Bar w="85%" />
                    <Bar w="70%" />
                    <Bar w="78%" />
                  </div>
                )
              )}
              {day.why && (
                <p className="mt-3 text-[14px] leading-relaxed text-[#B4B4BC]">
                  <span className="text-[#D4D4D8] font-medium">Why it matters: </span>
                  {day.why}
                </p>
              )}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {!done && (
                  <button type="button" onClick={() => onToggleDone(true)} className={`${PRIMARY_INLINE} h-9`}>
                    Mark {dayShort(day.day)} done
                  </button>
                )}
                {scripts.length > 0 && (
                  <button type="button" onClick={() => onOpenScript(scripts[0].id)} className={`${SECONDARY_INLINE} h-9`}>
                    <Clapperboard className="w-4 h-4 text-[#B4B4BC]" aria-hidden="true" />
                    {scripts.length === 1 ? "View the script" : `View the ${scripts.length} scripts`}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onAskAbout(`About ${dayName(day.day)} (${day.title}): `)}
                  className="h-9 px-3 text-[14px] font-medium text-[#B4B4BC] hover:text-[#F4F4F5] underline-offset-4 hover:underline cursor-pointer"
                >
                  Ask about this day
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  );
}

// ─── What to track, stop and start ───

function TrackCard({ plan, loading }: { plan: StrategyPlan; loading: boolean }) {
  return (
    <section aria-labelledby="track-title" className={`${card} p-5`}>
      <h2 id="track-title" className={h2}>
        What to track
      </h2>
      <div className="mt-4">
        <p className="text-[13px] text-[#8B8B94]">North Star</p>
        {plan.northStar ? (
          <>
            <p className="mt-1 text-[17px] leading-snug font-semibold text-[#F4F4F5]">{plan.northStar.metric}</p>
            {plan.northStar.how && <p className="mt-1.5 text-[14px] leading-relaxed text-[#B4B4BC]">{plan.northStar.how}</p>}
          </>
        ) : loading ? (
          <div className="mt-2 space-y-2">
            <Bar w="80%" h={18} />
            <Bar w="60%" />
          </div>
        ) : (
          <p className="mt-1 text-[15px] text-[#8B8B94]">Not set in this strategy</p>
        )}
      </div>
      <div className="mt-4 pt-4 border-t border-[#1C1C21]">
        <p className="text-[13px] text-[#8B8B94]">Kill signal</p>
        {plan.killSignal ? (
          <>
            <p className="mt-1 text-[15px] leading-snug font-medium text-[#F4F4F5]">{plan.killSignal.signal}</p>
            {plan.killSignal.action && <p className="mt-1.5 text-[14px] leading-relaxed text-[#B4B4BC]">{plan.killSignal.action}</p>}
          </>
        ) : loading ? (
          <div className="mt-2 space-y-2">
            <Bar w="75%" />
            <Bar w="55%" />
          </div>
        ) : (
          <p className="mt-1 text-[15px] text-[#8B8B94]">Not set in this strategy</p>
        )}
      </div>
    </section>
  );
}

function StopStartCard({ plan }: { plan: StrategyPlan }) {
  const list = (items: string[], dot: string) => (
    <ul className="mt-3 space-y-2.5">
      {items.map((item) => (
        <li key={item} className="flex gap-3 text-[14px] leading-relaxed text-[#D4D4D8]">
          <span className="mt-[9px] w-1.5 h-1.5 shrink-0 rounded-full" style={{ background: dot }} aria-hidden="true" />
          <span className="min-w-0">{item}</span>
        </li>
      ))}
    </ul>
  );
  return (
    <section aria-label="Stop and start" className={`${card} grid @2xl:grid-cols-2`}>
      {plan.stop.length > 0 && (
        <div className="p-5">
          <h2 className={h2}>Stop</h2>
          {list(plan.stop, "#52525B")}
        </div>
      )}
      {plan.start.length > 0 && (
        <div className={`p-5 ${plan.stop.length > 0 ? "border-t border-[#1C1C21] @2xl:border-t-0 @2xl:border-l" : ""}`}>
          <h2 className={h2}>Start</h2>
          {list(plan.start, PURPLE)}
        </div>
      )}
    </section>
  );
}
