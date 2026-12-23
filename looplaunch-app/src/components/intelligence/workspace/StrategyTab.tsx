"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion } from "motion/react";
import { Check, Clapperboard, Clock, OctagonAlert, RotateCcw, Star, X, type LucideIcon } from "lucide-react";
import { dayLabel, dayShort, nextDayIndex, todayIndex, type StrategyRef } from "@/lib/intelligence/plan";
import { localYmd, shortDate } from "@/lib/intelligence/start-date";
import type { PlanDay, StrategyPlan, VideoScript } from "@/lib/intelligence/types";
import { LoopyMascot } from "@/components/loopy/LoopyMascot";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { SlidePages } from "@/components/ui/SlidePages";
import { PRIMARY_INLINE, SECONDARY_INLINE } from "@/components/ui/fields";
import { MarkdownContent } from "../MarkdownContent";
import { AnswerBasis } from "./AnswerBasis";
import { display, sectionTitle as h2 } from "./display-font";
import { dayIcon, MARK, partIcon, TINT } from "./plan-look";
import { rise, SLIDE } from "./tabs";

export interface StrategyFocus {
  day?: number;
  section?: number;
  /** The stop and start card, or what to track */
  part?: "stop-start" | "track";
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
  /** What buyers search, beside the plan from the week down */
  aside?: ReactNode;
  /** The tab's own questions, under the plan */
  children: ReactNode;
}

const card = "rounded-[12px] bg-surface";
const quietAction = "h-9 px-3 rounded-[8px] text-[14px] font-medium text-soft hover:text-ink underline-offset-4 hover:underline cursor-pointer";
/** The big idea: one band across the top. Its explanation isn't shown here (since 2026-12-23); it stays in the saved plan, the PDF and the sheet. */
const IDEA = "mb-10 @2xl:mb-12";
/**
 * On a desktop screen (1280px and up) the idea runs on one line across the band: the size fits its length
 * to the band's width (Gabarito runs 0.41 to 0.46 of its size a letter on real ideas, 0.48 leaves room),
 * between 20px and 28px. Longer than that still fits, it wraps. 48px is the band's padding.
 */
const ideaFit = (line: string) => `clamp(20px, calc((100cqi - 48px) / ${(line.length * 0.48).toFixed(1)}), 28px)`;
/** North Star and Kill signal say their one thing in the same type; each keeps its own colour. Sized for a sentence, which the kill signal usually is. */
const TRACK_HEAD = `${display} mt-2 text-[18px] leading-[1.4] font-semibold text-pretty`;
/** Lights up the part a jump landed on */
const lit = (on: boolean) => `outline-offset-4 transition-[outline-color] duration-500 outline-2 ${on ? "outline-ink" : "outline-transparent"}`;

/** A flat bar at the size of the text it stands in for, while Loopy lays the plan out. */
const Bar = ({ w, h = 14 }: { w: string; h?: number }) => <span className="block rounded-md bg-hover" style={{ width: w, height: h }} aria-hidden="true" />;

/**
 * The Strategy tab. The big idea runs across the top; under it the plan reads down one column, one job
 * per section: the week (seven days to pick from, one day's work shown at a time), the number to watch,
 * what to stop and start, then the strategy's parts. The research sits beside that column.
 * Panels step up in lightness only; colour is for what it means (plan-look).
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
  aside,
  children,
}: StrategyTabProps) {
  const done = new Set(strategy.message.doneDays ?? []);
  // A plan with dates (the founder chose when to start) follows the calendar: the next day to do is
  // the first one not done from today on, and today's day says so.
  const today = localYmd();
  const next = nextDayIndex(plan, strategy.message.doneDays, today);
  const todayAt = todayIndex(plan, today);
  // The day picked from the week; until one is, the next day to do
  const [picked, setPicked] = useState<number | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const loading = planState === "loading";
  const shown = picked !== null && picked < plan.days.length ? picked : next;

  // A jump from the mind map picks the day (or finds the part) it points at, and lights it up.
  const focusId = focus
    ? focus.day !== undefined
      ? `day-${focus.day}`
      : focus.part
        ? `strategy-${focus.part}`
        : `strategy-part-${focus.section ?? 0}`
    : null;
  const [seenFocus, setSeenFocus] = useState<number | null>(null);
  if (focus && focusId && focus.key !== seenFocus) {
    setSeenFocus(focus.key);
    if (focus.day !== undefined) setPicked(focus.day);
    setFlash(focusId);
  }
  useEffect(() => {
    if (!focusId) return;
    // A day scrolls to the top of the week, so its tile and its work are both in view.
    const toDay = focusId.startsWith("day-");
    const scroll = window.setTimeout(
      () => document.getElementById(toDay ? "week-title" : focusId)?.scrollIntoView({ behavior: "smooth", block: toDay ? "start" : "center" }),
      80,
    );
    const clear = window.setTimeout(() => setFlash((f) => (f === focusId ? null : f)), 1800);
    return () => {
      window.clearTimeout(scroll);
      window.clearTimeout(clear);
    };
  }, [focus?.key, focusId]);

  /** On to the next day, from the end of the last one: back up to the week if it has scrolled away. */
  const startDay = (i: number) => {
    setPicked(i);
    document.getElementById("week-title")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  const scriptsFor = (dayIndex: number) => scripts?.filter((s) => s.day === dayIndex + 1) ?? [];
  const doneCount = plan.days.filter((_, i) => done.has(i)).length;
  const hasBasis = (strategy.message.evidence?.length ?? 0) + (strategy.message.sources?.length ?? 0) > 0;
  // Loopy's own plans always have their days (cleanPlan), so a plan without days was read from the text
  // and its cards would only repeat it: the strategy is then shown once, as Loopy wrote it, instead.
  const asWritten = plan.days.length === 0;
  const hasTrack = !asWritten && Boolean(plan.northStar || plan.killSignal || loading);
  return (
    // The tabs above and the question bar below stay on screen: a control reached with the keyboard stops clear of both
    <div className="@container [overflow-wrap:break-word] [&_:is(a,button)]:scroll-my-32">
      {planState && (
        <div
          role="status"
          className="mb-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-[10px] bg-surface px-4 py-3 text-[14px] text-soft"
        >
          {loading ? (
            <LatticeLoader label="Loopy is laying out your plan, day by day" pattern="orbit" fontSize={14} />
          ) : (
            <>
              <span>Couldn&apos;t lay out your plan just now, so it&apos;s shown as Loopy wrote it.</span>
              <button type="button" onClick={onRetryPlan} className="inline-flex items-center gap-1.5 text-ink font-medium hover:underline underline-offset-4 cursor-pointer">
                <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
                Try again
              </button>
            </>
          )}
        </div>
      )}

      {asWritten ? null : plan.bigIdea ? (
        <motion.section {...rise(0)} aria-labelledby="big-idea" className={`${IDEA} rounded-[12px] p-5 @2xl:p-6`} style={{ background: TINT.purple }}>
          <h2 id="big-idea" className="flex items-center gap-2.5 text-[14px] font-semibold" style={{ color: MARK.purple }}>
            <LoopyMascot size={32} />
            Big idea
          </h2>
          {/* Two lines at most on phones and tablets, wrapping as it needs; one line across the band on a desktop (ideaFit) */}
          <p
            className={`${display} mt-3 leading-[1.25] font-semibold text-ink text-balance ${plan.bigIdea.line.length > 90 ? "text-[18px] max-xl:@2xl:text-[20px]" : "text-[20px] max-xl:@2xl:text-[28px]"} xl:[font-size:var(--idea-fit)]`}
            style={{ "--idea-fit": ideaFit(plan.bigIdea.line) } as React.CSSProperties}
          >
            {plan.bigIdea.line}
          </p>
        </motion.section>
      ) : (
        loading && (
          <div className={`${IDEA} ${card} p-5 @2xl:p-6 space-y-4`} aria-hidden="true">
            <Bar w="92px" />
            <Bar w="min(560px, 85%)" h={28} />
          </div>
        )
      )}

      <div className="flex items-start gap-6">
        <div className="@container flex-1 min-w-0">
          <div className="space-y-10 @2xl:space-y-12">
            {/* The week: pick a day, see its work. One card, so it's clear the work belongs to the day picked. */}
            {plan.days.length > 0 && (
              <motion.section {...rise(1)} aria-labelledby="week-title">
                <div className="flex items-baseline justify-between gap-3">
                  <h2 id="week-title" className={`${h2} scroll-mt-32`}>
                    Your {plan.days.length} days
                  </h2>
                  <p aria-live="polite" className="text-[14px] text-soft tabular-nums">
                    {doneCount} of {plan.days.length} done
                  </p>
                </div>
                {next === -1 && <AllDone count={plan.days.length} onAskNext={() => onAskAbout(`I've finished all ${plan.days.length} days. What worked best: `)} />}
                <div className={`mt-4 ${card} ${lit(flash === `day-${shown}`)}`}>
                  <WeekStrip days={plan.days} done={done} next={next} today={todayAt} shown={shown} onPick={setPicked} />
                  {shown !== -1 && (
                    <DayPanel
                      day={plan.days[shown]}
                      index={shown}
                      done={done.has(shown)}
                      next={next}
                      isToday={shown === todayAt}
                      loadingSteps={loading}
                      scripts={scriptsFor(shown)}
                      onToggleDone={(v) => {
                        setPicked(shown); // stay on this day, so its tick is seen (and can be undone)
                        onToggleDay(shown, v);
                      }}
                      onStartDay={startDay}
                      onOpenScript={onOpenScript}
                      onAskAbout={onAskAbout}
                    />
                  )}
                </div>
              </motion.section>
            )}

            {hasTrack && <Track plan={plan} loading={loading} flash={flash === "strategy-track"} />}

            {!asWritten && (plan.stop.length > 0 || plan.start.length > 0) && <StopStart plan={plan} flash={flash === "strategy-stop-start"} />}

            {/* The strategy's parts, then what they're based on */}
            {!asWritten && (plan.sections.length > 0 || hasBasis) && (
              <motion.section {...rise(3)} aria-label="The strategy">
                {plan.sections.length > 0 && (
                  <>
                    <h2 id="parts-title" className={h2}>
                      The strategy
                    </h2>
                    <div className="mt-5 space-y-8">
                      {plan.sections.map((s, i) => {
                        const Icon = partIcon(s.title);
                        return (
                          <div
                            key={s.title}
                            id={`strategy-part-${i}`}
                            className={`grid gap-2 @3xl:grid-cols-[260px_minmax(0,1fr)] @3xl:gap-8 rounded-[4px] scroll-mt-32 ${lit(flash === `strategy-part-${i}`)}`}
                          >
                            <h3 className="flex items-start gap-2.5 text-[16px] leading-[1.6] font-semibold text-ink">
                              <Icon className="w-[18px] h-[18px] mt-1 shrink-0 text-muted" aria-hidden="true" />
                              <span className="min-w-0">{s.title}</span>
                            </h3>
                            <MarkdownContent content={s.body} className="text-[16px] max-w-[72ch]" />
                          </div>
                        );
                      })}
                    </div>
                  </>
                )}
                {hasBasis && (
                  <div className={plan.sections.length > 0 ? "mt-8 pt-5 border-t border-edge-strong" : undefined}>
                    <AnswerBasis message={strategy.message} bare />
                  </div>
                )}
              </motion.section>
            )}

            {asWritten && (
              <motion.section {...rise(0)} aria-labelledby="written-title">
                <h2 id="written-title" className={h2}>
                  Your {strategy.label}, as Loopy wrote it
                </h2>
                <div className={`mt-4 ${card} p-5 sm:p-7`}>
                  <MarkdownContent content={strategy.message.content} />
                  <AnswerBasis message={strategy.message} />
                </div>
              </motion.section>
            )}
          </div>

          {children}
        </div>
        {aside}
      </div>
    </div>
  );
}

// ─── The week ───

function WeekStrip({
  days,
  done,
  next,
  today,
  shown,
  onPick,
}: {
  days: PlanDay[];
  done: Set<number>;
  next: number;
  /** The day that falls on today's date, or -1 */
  today: number;
  shown: number;
  onPick: (i: number) => void;
}) {
  return (
    <ol className="p-1.5 @2xl:p-2 grid gap-1" style={{ gridTemplateColumns: `repeat(${Math.min(days.length, 7)}, minmax(0, 1fr))` }} aria-label="The week">
      {days.map((d, i) => {
        const isDone = done.has(i);
        const isShown = i === shown;
        const Icon = dayIcon(d);
        return (
          <li key={d.day}>
            <button
              type="button"
              onClick={() => onPick(i)}
              aria-pressed={isShown}
              aria-label={`${i === today ? "Today, " : ""}${dayLabel(d)}: ${d.title}${isDone ? ", done" : i === next ? ", next up" : ""}`}
              className={`relative w-full h-full min-h-16 @4xl:min-h-[92px] rounded-[8px] px-1 py-2.5 @4xl:p-3 flex flex-col items-center @4xl:items-start justify-center @4xl:justify-start @4xl:gap-2 @4xl:text-left cursor-pointer touch-manipulation transition-colors duration-200 active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-ink ${
                isShown ? "" : "hover:bg-field"
              }`}
            >
              {/* One highlight, which slides to the day picked, under the days it passes */}
              {isShown && <motion.span layoutId="week-day" transition={SLIDE} className="absolute inset-0" style={{ background: TINT.purple, borderRadius: 8 }} aria-hidden="true" />}
              <span
                className="relative z-[1] w-full flex flex-col-reverse @4xl:flex-row items-center justify-between gap-1.5 transition-colors duration-300"
                style={{ color: isShown ? MARK.purple : "var(--c-soft)" }}
              >
                <span className="flex flex-col items-center @4xl:flex-row @4xl:items-baseline @4xl:gap-1.5 min-w-0">
                  <span className="text-[13px] @4xl:text-[14px] font-semibold">{dayShort(d.day)}</span>
                  {/* A plan with dates: the day's date under its name ("22 Dec"), or "Today" */}
                  {d.date && (
                    <span className={`text-[11px] @4xl:text-[13px] leading-tight whitespace-nowrap tabular-nums ${i === today ? "font-semibold" : "font-medium"}`}>
                      {i === today ? "Today" : shortDate(d.date)}
                    </span>
                  )}
                </span>
                <AnimatePresence initial={false} mode="popLayout">
                  {isDone ? (
                    <motion.span key="tick" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ type: "spring", duration: 0.4, bounce: 0.45 }}>
                      <Tick />
                    </motion.span>
                  ) : (
                    <motion.span key="icon" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                      <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
                    </motion.span>
                  )}
                </AnimatePresence>
              </span>
              <span className={`relative z-[1] hidden @4xl:block max-w-full text-[14px] leading-[1.35] font-medium transition-colors duration-300 ${isDone && !isShown ? "text-soft" : "text-ink"}`}>{d.title}</span>
            </button>
          </li>
        );
      })}
    </ol>
  );
}

const Tick = () => (
  <svg viewBox="0 0 18 18" width={18} height={18} aria-hidden="true">
    <circle cx="9" cy="9" r="9" fill={MARK.green} />
    <path d="M5.3 9.3 7.8 11.8 12.7 6.7" fill="none" stroke={TINT.green} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

function AllDone({ count, onAskNext }: { count: number; onAskNext: () => void }) {
  return (
    <div className="mt-4 rounded-[12px] p-5 flex flex-col @2xl:flex-row @2xl:items-center justify-between gap-4" style={{ background: TINT.green }}>
      <div className="flex items-center gap-3">
        <LoopyMascot size={40} mood="cheer" />
        <p className="text-[16px] leading-[1.5] text-body">
          <span className="font-semibold text-ink">All {count} days done.</span> Tell Loopy what worked, and it will help you plan your next week.
        </p>
      </div>
      <button type="button" onClick={onAskNext} className={`${PRIMARY_INLINE} shrink-0 self-start @2xl:self-auto`}>
        Ask Loopy what&apos;s next
      </button>
    </div>
  );
}

/** The picked day's work: its title and buttons, then what to do and why beside how to do it. Picking another day slides to it. */
function DayPanel({
  day,
  index,
  done,
  next,
  isToday,
  loadingSteps,
  scripts,
  onToggleDone,
  onStartDay,
  onOpenScript,
  onAskAbout,
}: {
  day: PlanDay;
  index: number;
  done: boolean;
  next: number;
  /** The day falls on today's date (only for a plan with dates) */
  isToday: boolean;
  loadingSteps: boolean;
  /** The scripts posted on this day */
  scripts: VideoScript[];
  onToggleDone: (done: boolean) => void;
  onStartDay: (index: number) => void;
  onOpenScript: (id: string) => void;
  onAskAbout: (prompt: string) => void;
}) {
  const hasSteps = day.steps.length > 0 || loadingSteps;

  // Marking a day done (or undoing it, or going on to the next) swaps the button that was pressed for
  // another one: keep the keyboard on the buttons instead of sending it back to the top of the page.
  const panel = useRef<HTMLDivElement>(null);
  const acted = useRef(false);
  useEffect(() => {
    if (!acted.current) return;
    acted.current = false;
    // The day before may still be on its way out, so look in this day's page
    panel.current?.querySelector<HTMLButtonElement>(`[data-page="${index}"] button`)?.focus({ preventScroll: true });
  }, [done, index]);
  const act = (run: () => void) => () => {
    acted.current = true;
    run();
  };

  return (
    <div ref={panel} className="border-t border-edge-strong">
      <SlidePages index={index}>
        <div className="p-5 @2xl:p-6 grid gap-y-5 gap-x-8 @4xl:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <p className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] font-medium text-soft">
              <span style={index === next || isToday ? { color: MARK.purple } : undefined}>
                {isToday ? "Today, " : index === next ? "Next up: " : ""}
                {dayLabel(day)}
              </span>
              {day.minutes !== undefined && (
                <span className="inline-flex items-center gap-1.5 tabular-nums">
                  <Clock className="w-4 h-4" aria-hidden="true" />
                  {day.minutes}&nbsp;min
                </span>
              )}
            </p>
            <h3 className={`${display} mt-1 text-[20px] leading-[1.25] font-semibold text-ink text-balance`}>{day.title}</h3>
          </div>

          {/* Under the title, or beside it where there's room, so today's button is on the first screen; on phones, after the work */}
          <div className="order-last @lg:order-none flex flex-wrap items-center @4xl:self-start @4xl:justify-end @4xl:-mr-3 gap-x-1 gap-y-2">
            {done ? (
              <>
                {next !== -1 && (
                  <button type="button" onClick={act(() => onStartDay(next))} className={`${PRIMARY_INLINE} mr-1`}>
                    Start day {next + 1}
                  </button>
                )}
                <p className={`h-9 pr-1.5 inline-flex items-center gap-2 text-[14px] font-medium text-ink ${next !== -1 ? "pl-2" : ""}`}>
                  <Tick />
                  {dayShort(day.day)} done
                </p>
                <button type="button" onClick={act(() => onToggleDone(false))} className={quietAction}>
                  Undo
                </button>
              </>
            ) : (
              <button type="button" onClick={act(() => onToggleDone(true))} className={`${PRIMARY_INLINE} mr-1`}>
                <Check className="w-4 h-4" strokeWidth={2.75} aria-hidden="true" />
                Mark {dayShort(day.day)} done
              </button>
            )}
            {scripts.length > 0 && (
              <button type="button" onClick={() => onOpenScript(scripts[0].id)} className={SECONDARY_INLINE}>
                <Clapperboard className="w-4 h-4 text-soft" aria-hidden="true" />
                {scripts.length === 1 ? "View the script" : `View the ${scripts.length} scripts`}
              </button>
            )}
            <button type="button" onClick={() => onAskAbout(`About ${dayLabel(day)} (${day.title}): `)} className={quietAction}>
              Ask about this day
            </button>
          </div>

          <div className={`min-w-0 @4xl:col-span-2 grid gap-6 @3xl:gap-10 ${hasSteps ? "@3xl:grid-cols-2" : ""}`}>
            <div className="min-w-0">
              <p className="text-[16px] leading-[1.6] text-near text-pretty">{day.task}</p>
              {day.why && (
                <p className="mt-4 text-[16px] leading-[1.6] text-soft text-pretty">
                  <span className="text-ink font-semibold">Why it matters: </span>
                  {day.why}
                </p>
              )}
            </div>
            {hasSteps &&
              (day.steps.length > 0 ? (
                <ol className="min-w-0 space-y-3.5">
                  {day.steps.map((step, si) => (
                    <li key={step} className="flex gap-3 text-[16px] leading-[1.6] text-near">
                      <span className="w-4 shrink-0 font-semibold tabular-nums" style={{ color: MARK.purple }} aria-hidden="true">
                        {si + 1}
                      </span>
                      <span className="min-w-0 text-pretty">{step}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <div className="space-y-5 pt-2" aria-hidden="true">
                  <Bar w="85%" />
                  <Bar w="70%" />
                  <Bar w="78%" />
                </div>
              ))}
          </div>
        </div>
      </SlidePages>
    </div>
  );
}

// ─── What to track, stop and start ───

/** The number to grow and the sign to change course: one card in two halves. */
function Track({ plan, loading, flash }: { plan: StrategyPlan; loading: boolean; flash: boolean }) {
  const missing = loading ? (
    <div className="mt-3 space-y-3">
      <Bar w="80%" h={20} />
      <Bar w="60%" />
    </div>
  ) : (
    <p className="mt-2 text-[16px] text-soft">Not set in this strategy</p>
  );
  const half = (label: string, Icon: LucideIcon, color: string, main?: ReactNode, detail?: string) => (
    <div className="p-5 @2xl:p-6 border-edge-strong not-first:border-t @3xl:not-first:border-t-0 @3xl:not-first:border-l">
      <h3 className="flex items-center gap-2 text-[14px] font-semibold" style={{ color }}>
        <Icon className="w-[18px] h-[18px]" aria-hidden="true" />
        {label}
      </h3>
      {main ?? missing}
      {main && detail && <p className="mt-2 text-[16px] leading-[1.6] text-soft text-pretty">{detail}</p>}
    </div>
  );
  return (
    <motion.section {...rise(2)} id="strategy-track" aria-labelledby="track-title" className="scroll-mt-32">
      <h2 id="track-title" className={h2}>
        What to track
      </h2>
      <div className={`mt-4 ${card} grid @3xl:grid-cols-2 ${lit(flash)}`}>
        {half(
          "North Star",
          Star,
          MARK.blue,
          plan.northStar && (
            <p className={TRACK_HEAD} style={{ color: MARK.blue }}>
              {plan.northStar.metric}
            </p>
          ),
          plan.northStar?.how,
        )}
        {half(
          "Kill signal",
          OctagonAlert,
          MARK.red,
          plan.killSignal && <p className={`${TRACK_HEAD} text-ink`}>{plan.killSignal.signal}</p>,
          plan.killSignal?.action,
        )}
      </div>
    </motion.section>
  );
}

function StopStart({ plan, flash }: { plan: StrategyPlan; flash: boolean }) {
  const side = (title: string, items: string[], Icon: LucideIcon, tone: "red" | "green") =>
    items.length > 0 && (
      <div className="p-5 @2xl:p-6" style={{ background: TINT[tone] }}>
        <h2 className={h2}>{title}</h2>
        <ul className="mt-3 space-y-3">
          {items.map((item) => (
            <li key={item} className="flex gap-3 text-[16px] leading-[1.6] text-near">
              <Icon className="w-[18px] h-[18px] mt-1 shrink-0" strokeWidth={2.5} style={{ color: MARK[tone] }} aria-hidden="true" />
              <span className="min-w-0 text-pretty">{item}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  return (
    <motion.section
      {...rise(2)}
      id="strategy-stop-start"
      aria-label="Stop and start"
      className={`grid overflow-hidden rounded-[12px] scroll-mt-32 ${plan.stop.length > 0 && plan.start.length > 0 ? "@3xl:grid-cols-2" : ""} ${lit(flash)}`}
    >
      {side("Stop", plan.stop, X, "red")}
      {side("Start", plan.start, Check, "green")}
    </motion.section>
  );
}
