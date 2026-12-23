"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { AnimatePresence, LayoutGroup, motion, useDragControls, useMotionValue, useReducedMotion, useSpring, useTransform, useVelocity } from "motion/react";
import { CalendarDays, Check, ChevronDown, CircleDashed, Clapperboard, Columns3, Film, List, Type, type LucideIcon } from "lucide-react";
import { SCRIPT_FORMAT, SCRIPT_STATUSES, STATUS_LABEL, dayLabel, dayShort, scriptDayLabels, statusCounts, statusOf } from "@/lib/intelligence/plan";
import { shortDate } from "@/lib/intelligence/start-date";
import type { ScriptStatus, StrategyPlan, VideoScript } from "@/lib/intelligence/types";
import { AnimatedHeight } from "@/components/ui/AnimatedHeight";
import { RollWord } from "@/components/ui/RollWord";
import { SquashSwitch } from "@/components/ui/SquashSwitch";
import { sectionTitle } from "./display-font";
import { EASE_OUT, rise } from "./tabs";
import { fade } from "./plan-look";

/**
 * Red, purple and green, the way a content calendar marks progress: on 2026-12-13 the team sent
 * a Notion content calendar and asked for a checklist like it. Editing was yellow until 2026-12-19, when
 * the founder asked for no yellow. Posted goes grey: it's done, so it steps back.
 */
const STATUS_STYLE: Record<ScriptStatus, { dot: string; bg: string; text: string }> = {
  todo: { dot: "var(--c-danger)", bg: fade("var(--c-danger)", 14), text: "var(--c-danger-soft)" },
  editing: { dot: "var(--c-purple-line)", bg: fade("var(--c-purple-line)", 16), text: "var(--c-purple-mark)" },
  ready: { dot: "var(--c-go)", bg: fade("var(--c-go)", 13), text: "var(--c-go-soft)" },
  posted: { dot: "var(--c-muted)", bg: "var(--c-hair)", text: "var(--c-soft)" },
};
/** For narrow places: the week's columns and the board's cards */
const SHORT: Record<ScriptStatus, string> = { todo: "To film", editing: "Editing", ready: "Ready", posted: "Posted" };

type View = "all" | "week" | "status";
const VIEWS: { id: View; label: string; Icon: LucideIcon }[] = [
  { id: "all", label: "All content", Icon: List },
  { id: "week", label: "Week", Icon: CalendarDays },
  { id: "status", label: "Status", Icon: Columns3 },
];

const line = "border-hair";
const cardTitle =
  "block w-full text-left text-[13px] leading-snug font-medium text-ink underline-offset-4 decoration-faint hover:underline cursor-pointer rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-ink";

/** Scripts in the order the week runs; ones without a day go last. */
const byDay = (scripts: VideoScript[]) => [...scripts].sort((a, b) => (a.day ?? 99) - (b.day ?? 99));
/** "Tuesday, video 1 of 2" → "Tuesday" */
const dayOnly = (label: string | undefined) => label?.split(",")[0];

interface ContentChecklistProps {
  scripts: VideoScript[];
  plan: StrategyPlan;
  onSetStatus: (scriptId: string, status: ScriptStatus) => void;
  /** Scrolls to the script's card below and lights it up */
  onOpenScript: (scriptId: string) => void;
  /** Opens the day in the Strategy tab (0 = the plan's first day) */
  onOpenDay: (day: number) => void;
}

/**
 * The Content tab's checklist, laid out like a content calendar: every script with its format,
 * the day it's for and where it is (to film, editing, ready to post, posted), as a table, a week
 * or a board. A status is one tap and saves straight away; no AI is involved.
 */
export function ContentChecklist({ scripts, plan, onSetStatus, onOpenScript, onOpenDay }: ContentChecklistProps) {
  const [view, setView] = useState<View>("all");
  const reduce = useReducedMotion();
  const counts = statusCounts(scripts);
  const dayLabels = scriptDayLabels(scripts, plan);
  // Posted ones can step aside in the table and the week; the board keeps a column for them
  const [hidePosted, setHidePosted] = useState(false);
  const canHide = counts.posted > 0 && counts.posted < scripts.length && view !== "status";
  const ordered = byDay(canHide && hidePosted ? scripts.filter((s) => statusOf(s) !== "posted") : scripts);

  const hideSwitch = (className: string) => (
    <AnimatePresence initial={false}>
      {canHide && (
        <motion.div key="hide" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.25 }} className={className}>
          <SquashSwitch checked={hidePosted} onChange={setHidePosted} label="Hide posted" />
        </motion.div>
      )}
    </AnimatePresence>
  );

  return (
    <motion.section {...rise(0)} aria-labelledby="checklist-title" className="rounded-[12px] bg-surface p-5 sm:p-6">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h2 id="checklist-title" className={sectionTitle}>
            Content checklist
          </h2>
          <p className="mt-1 text-[15px] leading-relaxed text-soft">Every video from script to posted. Tap a status to move it along.</p>
        </div>
        <div className="max-sm:w-full flex items-center justify-between gap-4">
          <p className="text-[14px] text-soft">
            <RollWord text={String(counts.posted)} order={counts.posted} className="font-semibold text-ink tabular-nums" />{" "}
            of {scripts.length} posted
          </p>
          {/* On a phone it shares this line: a line of its own would push the table down when it appears */}
          {hideSwitch("sm:hidden -my-2")}
        </div>
      </div>

      <div className="mt-4 sm:min-h-9 flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <LayoutGroup id="checklist-view">
        <div role="group" aria-label="View" className="flex flex-wrap gap-1">
          {VIEWS.map(({ id, label, Icon }) => {
            const active = view === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setView(id)}
                className={`relative h-8 px-3 inline-flex items-center gap-1.5 rounded-full text-[13px] font-medium transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ink ${
                  active ? "text-ink" : "text-muted hover:text-body"
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="checklist-view-pill"
                    transition={{ type: "spring", stiffness: 500, damping: 40 }}
                    className="absolute inset-0 rounded-full bg-hair"
                    aria-hidden="true"
                  />
                )}
                <Icon className="relative w-4 h-4" aria-hidden="true" />
                <span className="relative">{label}</span>
              </button>
            );
          })}
        </div>
      </LayoutGroup>
      {hideSwitch("max-sm:hidden")}
      </div>

      {/* AnimatedHeight sets its own margin, so the gap above it lives out here */}
      <div className="mt-4">
      <AnimatedHeight clipWhileMoving>
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={view}
            initial={reduce ? false : { opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0, transition: { duration: 0.24, ease: EASE_OUT } }}
            exit={{ opacity: 0, transition: { duration: 0.1 } }}
          >
            {view === "all" && <Table scripts={ordered} dayLabels={dayLabels} onSetStatus={onSetStatus} onOpenScript={onOpenScript} onOpenDay={onOpenDay} />}
            {view === "week" && <Week scripts={ordered} plan={plan} onSetStatus={onSetStatus} onOpenScript={onOpenScript} onOpenDay={onOpenDay} />}
            {view === "status" && <Board scripts={ordered} dayLabels={dayLabels} onSetStatus={onSetStatus} onOpenScript={onOpenScript} />}
          </motion.div>
        </AnimatePresence>
      </AnimatedHeight>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2">
        <ul aria-label="Scripts at each status" className="flex flex-wrap gap-x-4 gap-y-1">
          {SCRIPT_STATUSES.map((st) => (
            <li key={st} className="inline-flex items-center gap-1.5 text-[13px] text-muted">
              <span className="w-2 h-2 rounded-full" style={{ background: STATUS_STYLE[st].dot }} aria-hidden="true" />
              {STATUS_LABEL[st]}
              <RollWord text={String(counts[st])} order={counts[st]} className="text-body tabular-nums" />
            </li>
          ))}
        </ul>
      </div>
    </motion.section>
  );
}

// ─── All content: a table, like the calendar's main view ───

function Th({ icon: Icon, children, className = "" }: { icon: LucideIcon; children: string; className?: string }) {
  return (
    <th scope="col" className={`py-2 px-3 first:pl-0 text-[13px] font-normal text-muted whitespace-nowrap ${className}`}>
      <span className="inline-flex items-center gap-1.5">
        <Icon className="w-3.5 h-3.5" aria-hidden="true" />
        {children}
      </span>
    </th>
  );
}

function Table({
  scripts,
  dayLabels,
  onSetStatus,
  onOpenScript,
  onOpenDay,
}: {
  scripts: VideoScript[];
  dayLabels: Record<string, string>;
  onSetStatus: (scriptId: string, status: ScriptStatus) => void;
  onOpenScript: (scriptId: string) => void;
  onOpenDay: (day: number) => void;
}) {
  const reduce = useReducedMotion();
  const cell = `py-2 px-3 border-l ${line} align-middle`;
  return (
    <table className="w-full border-collapse text-left">
      <caption className="sr-only">Your scripts and where each one is</caption>
      <thead>
        <tr className={`border-b ${line}`}>
          <Th icon={Type}>Name</Th>
          <Th icon={Film} className={`hidden @2xl:table-cell border-l ${line}`}>
            Format
          </Th>
          <Th icon={CalendarDays} className={`hidden @2xl:table-cell border-l ${line}`}>
            Post on
          </Th>
          {/* Room for the longest status, so the titles don't re-wrap when a pill's word gets longer */}
          <Th icon={CircleDashed} className={`w-[146px] @2xl:w-[170px] border-l ${line}`}>
            Status
          </Th>
        </tr>
      </thead>
      <tbody>
        {/* A row stays long enough to show its new status before "Hide posted" takes it away */}
        <AnimatePresence>
        {scripts.map((s, i) => (
          <motion.tr
            key={s.id}
            initial={reduce ? false : { opacity: 0 }}
            animate={{ opacity: 1, transition: { duration: 0.3, ease: EASE_OUT, delay: 0.08 + i * 0.04 } }}
            exit={{ opacity: 0, transition: { duration: 0.25 } }}
            className={`border-b ${line}`}
          >
            <td className="py-2.5 pr-3 align-middle">
              <button
                type="button"
                onClick={() => onOpenScript(s.id)}
                title="Show this script"
                className="group flex items-start gap-2.5 w-full text-left cursor-pointer rounded-[6px] outline-none focus-visible:ring-2 focus-visible:ring-ink"
              >
                <Clapperboard className="w-4 h-4 mt-0.5 shrink-0 text-muted group-hover:text-body transition-colors" aria-hidden="true" />
                <span className="min-w-0">
                  <span
                    className={`block text-[14px] leading-snug font-medium underline-offset-4 decoration-faint group-hover:underline transition-colors duration-300 ${
                      statusOf(s) === "posted" ? "text-soft" : "text-ink"
                    }`}
                  >
                    {s.title}
                  </span>
                  {/* Format and day fold under the name when the table is narrow */}
                  <span className="@2xl:hidden mt-0.5 block text-[12px] text-muted">
                    {[SCRIPT_FORMAT, dayOnly(dayLabels[s.id]) ?? "Any day"].join(" · ")}
                  </span>
                </span>
              </button>
            </td>
            <td className={`hidden @2xl:table-cell ${cell} text-[14px] text-soft whitespace-nowrap`} title={s.length}>
              {SCRIPT_FORMAT}
            </td>
            <td className={`hidden @2xl:table-cell ${cell}`}>
              {s.day && dayLabels[s.id] ? (
                <button
                  type="button"
                  onClick={() => onOpenDay(s.day! - 1)}
                  title={`Open ${dayOnly(dayLabels[s.id])} in Strategy`}
                  className="text-left text-[14px] text-soft hover:text-ink underline-offset-4 hover:underline cursor-pointer rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-ink"
                >
                  {dayLabels[s.id]}
                </button>
              ) : (
                <span className="text-[14px] text-muted">Any day</span>
              )}
            </td>
            <td className={`${cell} pr-0 whitespace-nowrap`}>
              <StatusPicker status={statusOf(s)} title={s.title} onChange={(st) => onSetStatus(s.id, st)} />
            </td>
          </motion.tr>
        ))}
        </AnimatePresence>
      </tbody>
    </table>
  );
}

// ─── Week: the plan's days, each with its videos ───

function Week({
  scripts,
  plan,
  onSetStatus,
  onOpenScript,
  onOpenDay,
}: {
  scripts: VideoScript[];
  plan: StrategyPlan;
  onSetStatus: (scriptId: string, status: ScriptStatus) => void;
  onOpenScript: (scriptId: string) => void;
  onOpenDay: (day: number) => void;
}) {
  const loose = scripts.filter((s) => !s.day || !plan.days[s.day - 1]);
  // Title and pill side by side when the days stack; stacked inside the week's narrow columns
  const card = (s: VideoScript, align: "left" | "right") => (
    <div key={s.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-[8px] bg-surface border border-edge-strong p-2.5 @4xl:block">
      <div className="min-w-0 flex-1">
        <button type="button" onClick={() => onOpenScript(s.id)} title="Show this script" className={cardTitle}>
          {s.title}
        </button>
        <p className="mt-1 text-[12px] text-muted">{SCRIPT_FORMAT}</p>
      </div>
      <div className="shrink-0 @4xl:mt-2">
        <StatusPicker short status={statusOf(s)} title={s.title} align={align} onChange={(st) => onSetStatus(s.id, st)} />
      </div>
    </div>
  );

  return (
    <div>
      <ol className="grid gap-2 @4xl:grid-cols-7">
        {plan.days.map((d, i) => {
          const list = scripts.filter((s) => s.day === i + 1);
          // Menus open toward the middle, so the weekend's don't run off the page
          const align = i >= 4 ? "right" : "left";
          return (
            <li key={i} className="grid grid-cols-[72px_minmax(0,1fr)] gap-3 rounded-[10px] bg-raised p-3 @4xl:block @4xl:min-h-[150px]">
              <button
                type="button"
                onClick={() => onOpenDay(i)}
                title={`Open ${dayLabel(d)} in Strategy`}
                className="group self-start text-left cursor-pointer rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-ink"
              >
                <span className="block text-[13px] font-semibold text-ink whitespace-nowrap">
                  {dayShort(d.day)}
                  {/* A plan with dates: "Tue 22 Dec" */}
                  {d.date && <span className="font-medium text-soft tabular-nums"> {shortDate(d.date)}</span>}
                </span>
                <span className="block text-[12px] leading-snug text-muted group-hover:text-soft transition-colors line-clamp-2">{d.title}</span>
              </button>
              <div className="space-y-2 @4xl:mt-3">
                {list.length ? list.map((s) => card(s, align)) : <p className="py-1 text-[12px] text-muted">No video</p>}
              </div>
            </li>
          );
        })}
      </ol>
      {loose.length > 0 && (
        <div className="mt-3 rounded-[10px] bg-raised p-3">
          <p className="text-[13px] font-semibold text-ink">Any day</p>
          <div className="mt-2 grid gap-2 @2xl:grid-cols-2 @4xl:grid-cols-4">{loose.map((s) => card(s, "left"))}</div>
        </div>
      )}
    </div>
  );
}

// ─── Status: a board, one column per status; a card glides across when it moves ───

function Board({
  scripts,
  dayLabels,
  onSetStatus,
  onOpenScript,
}: {
  scripts: VideoScript[];
  dayLabels: Record<string, string>;
  onSetStatus: (scriptId: string, status: ScriptStatus) => void;
  onOpenScript: (scriptId: string) => void;
}) {
  const columns = useRef<Partial<Record<ScriptStatus, HTMLElement | null>>>({});
  // The column a card is held over, lit so it's clear where it will land
  const [over, setOver] = useState<ScriptStatus | null>(null);
  const columnAt = (x: number, y: number) =>
    SCRIPT_STATUSES.find((st) => {
      const r = columns.current[st]?.getBoundingClientRect();
      return r && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    }) ?? null;

  return (
    <LayoutGroup id="checklist-board">
      <p className="hidden pointer-fine:block mb-2 text-[14px] text-soft">Drag a card to its next column, or tap its status.</p>
      <div className="grid gap-2 @2xl:grid-cols-2 @4xl:grid-cols-4">
        {SCRIPT_STATUSES.map((st, ci) => {
          const list = scripts.filter((s) => statusOf(s) === st);
          return (
            <section
              key={st}
              ref={(el) => {
                columns.current[st] = el;
              }}
              aria-label={`${STATUS_LABEL[st]}: ${list.length}`}
              className="rounded-[10px] p-3 @4xl:min-h-[180px] transition-[background-color,box-shadow] duration-200"
              style={over === st ? { background: STATUS_STYLE[st].bg, boxShadow: `inset 0 0 0 1.5px ${fade(STATUS_STYLE[st].dot, 50)}` } : { background: "var(--c-raised)" }}
            >
              <div className="flex items-center gap-2">
                <StatusPill status={st} />
                <span className="text-[13px] text-muted tabular-nums">{list.length}</span>
              </div>
              <div className="mt-3 space-y-2">
                {list.map((s) => (
                  <BoardCard
                    key={s.id}
                    id={s.id}
                    onHold={(x, y) => setOver(columnAt(x, y))}
                    onDrop={(x, y) => {
                      setOver(null);
                      const to = columnAt(x, y);
                      if (to && to !== st) onSetStatus(s.id, to);
                    }}
                  >
                    <button type="button" onClick={() => onOpenScript(s.id)} title="Show this script" className={cardTitle}>
                      {s.title}
                    </button>
                    <p className="mt-1 text-[12px] text-muted">{[SCRIPT_FORMAT, dayOnly(dayLabels[s.id]) ?? "Any day"].join(" · ")}</p>
                    <div className="mt-2.5">
                      <StatusPicker
                        short
                        status={st}
                        title={s.title}
                        align={ci >= 2 ? "right" : "left"}
                        onChange={(next) => onSetStatus(s.id, next)}
                      />
                    </div>
                  </BoardCard>
                ))}
                {!list.length && (
                  <p className="rounded-[8px] border border-dashed border-line-strong px-3 py-3 text-center text-[13px] text-muted">Nothing here yet</p>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </LayoutGroup>
  );
}

/**
 * A card a mouse can pick up: it leans the way it's being moved, the faster the further, and hangs
 * straight when it's still. On touch screens and the keyboard, its status moves it instead.
 */
function BoardCard({ id, onHold, onDrop, children }: { id: string; onHold: (x: number, y: number) => void; onDrop: (x: number, y: number) => void; children: ReactNode }) {
  const reduce = useReducedMotion();
  const controls = useDragControls();
  const x = useMotionValue(0);
  const speed = useVelocity(x);
  const lean = useSpring(useTransform(speed, [-1400, 0, 1400], reduce ? [0, 0, 0] : [-9, 0, 9]), { stiffness: 260, damping: 22 });
  const [held, setHeld] = useState(false);
  // Letting go over the title isn't a click on it
  const moved = useRef(false);
  return (
    <motion.div
      layoutId={`board-${id}`}
      drag
      dragControls={controls}
      dragListener={false}
      dragSnapToOrigin
      dragElastic={1}
      dragMomentum={false}
      onPointerDown={(e) => {
        moved.current = false;
        if (e.pointerType !== "mouse" || e.button !== 0 || (e.target as HTMLElement).closest("[aria-haspopup],[role=menu]")) return;
        controls.start(e, { distanceThreshold: 5 });
      }}
      onDragStart={() => {
        moved.current = true;
        setHeld(true);
      }}
      onDrag={(e) => {
        if ("clientX" in e) onHold(e.clientX, e.clientY);
      }}
      onDragEnd={(e) => {
        setHeld(false);
        if ("clientX" in e) onDrop(e.clientX, e.clientY);
      }}
      onClickCapture={(e) => {
        if (!moved.current) return;
        moved.current = false;
        e.preventDefault();
        e.stopPropagation();
      }}
      transition={{ layout: { duration: 0.45, ease: EASE_OUT } }}
      style={{ x, rotate: lean, zIndex: held ? 30 : undefined }}
      className={`relative rounded-[8px] bg-surface border p-3 pointer-fine:cursor-grab select-none ${held ? "border-faint shadow-[0_16px_40px_rgb(0_0_0/calc(0.5*var(--c-shade)))] pointer-fine:cursor-grabbing" : "border-edge-strong"}`}
    >
      {children}
    </motion.div>
  );
}

// ─── The status pill, and the menu that changes it ───

function StatusPill({ status, short = false }: { status: ScriptStatus; short?: boolean }) {
  const s = STATUS_STYLE[status];
  return (
    <span className="inline-flex items-center gap-1.5 h-6 px-2 rounded-full text-[12px] font-medium whitespace-nowrap" style={{ background: s.bg, color: s.text }}>
      <span className="w-1.5 h-1.5 shrink-0 rounded-full" style={{ background: s.dot }} aria-hidden="true" />
      {short ? SHORT[status] : STATUS_LABEL[status]}
    </span>
  );
}

const MENU_W = 176;
/** How long the menu shows its tick moving to the new status, then how long it takes to close (ms) */
const TICK_MS = 170;
const CLOSE_MS = 110;

/** A script's status as a coloured pill; tapping it opens the four statuses to pick from. */
export function StatusPicker({
  status,
  title,
  onChange,
  short = false,
  align = "right",
}: {
  status: ScriptStatus;
  /** The script's title, for screen readers */
  title: string;
  onChange: (status: ScriptStatus) => void;
  short?: boolean;
  /** Which edge of the pill the menu lines up with, when there's room on that side */
  align?: "left" | "right";
}) {
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(false);
  const [side, setSide] = useState(align);
  const wrap = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const options = useRef<(HTMLButtonElement | null)[]>([]);
  const reduce = useReducedMotion();
  const s = STATUS_STYLE[status];
  // The status just tapped, until the pill has it
  const [picked, setPicked] = useState<ScriptStatus | null>(null);
  const ticked = picked ?? status;
  const timer = useRef<number | undefined>(undefined);
  const waiting = useRef<(() => void) | null>(null);
  const finish = () => {
    window.clearTimeout(timer.current);
    waiting.current?.();
    waiting.current = null;
  };
  // Left the page (or the board's column) before the menu had closed: the change still counts
  useEffect(
    () => () => {
      window.clearTimeout(timer.current);
      waiting.current?.();
    },
    []
  );

  useEffect(() => {
    if (!open) return;
    options.current.find((el) => el?.getAttribute("aria-checked") === "true")?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      trigger.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = () => {
    finish();
    if (!open && trigger.current) {
      // Near the bottom of the window (the question bar sits there), the menu opens upward.
      const r = trigger.current.getBoundingClientRect();
      setUp(window.innerHeight - r.bottom < 260 && r.top > 220);
      // ...and it never runs off the side of the window
      const fitsRight = r.left + MENU_W <= window.innerWidth - 8;
      const fitsLeft = r.right - MENU_W >= 8;
      setSide(align === "left" ? (fitsRight || !fitsLeft ? "left" : "right") : fitsLeft || !fitsRight ? "right" : "left");
    }
    setOpen((o) => !o);
  };

  const choose = (next: ScriptStatus) => {
    trigger.current?.focus({ preventScroll: true });
    window.clearTimeout(timer.current);
    waiting.current = null;
    if (next === status || reduce) {
      setPicked(null);
      setOpen(false);
      if (next !== status) onChange(next);
      return;
    }
    // One thing after another: the tick moves, the menu closes, then the pill takes its new colour
    setPicked(next);
    waiting.current = () => {
      setPicked(null);
      onChange(next);
    };
    timer.current = window.setTimeout(() => {
      setOpen(false);
      timer.current = window.setTimeout(finish, CLOSE_MS);
    }, TICK_MS);
  };

  const onMenuKey = (e: ReactKeyboardEvent) => {
    const n = SCRIPT_STATUSES.length;
    const at = options.current.findIndex((el) => el === document.activeElement);
    const next =
      e.key === "ArrowDown" ? (at + 1) % n : e.key === "ArrowUp" ? (at - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (e.key === "Tab") setOpen(false);
    if (next < 0) return;
    e.preventDefault();
    options.current[next]?.focus();
  };

  return (
    <div ref={wrap} className="relative inline-flex">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${title}: ${STATUS_LABEL[status]}. Change the status`}
        onClick={toggle}
        className="group relative inline-flex items-center gap-1.5 h-7 pl-2.5 pr-1.5 rounded-full text-[13px] font-medium whitespace-nowrap cursor-pointer outline-none transition-[color,transform] duration-300 active:scale-[0.96] focus-visible:ring-2 focus-visible:ring-ink"
        style={{ color: s.text }}
      >
        {/* The new colour spreads out from the dot, over the old one. Solid, so the two don't mix on the way. */}
        <AnimatePresence initial={false}>
          <motion.span
            key={status}
            initial={reduce ? { opacity: 0 } : { clipPath: "circle(0% at 14px 50%)" }}
            animate={{ opacity: 1, clipPath: "circle(150% at 14px 50%)" }}
            exit={{ opacity: 0, transition: { duration: 0.05, delay: 0.5 } }}
            transition={{ duration: 0.55, ease: EASE_OUT }}
            className="absolute inset-0 rounded-full bg-surface"
            aria-hidden="true"
          >
            <span className="absolute inset-0 rounded-full" style={{ background: s.bg }} />
          </motion.span>
        </AnimatePresence>
        <motion.span
          key={status}
          initial={reduce ? false : { scale: 0.2 }}
          animate={{ scale: 1 }}
          transition={{ type: "spring", stiffness: 520, damping: 26 }}
          className="relative w-2 h-2 shrink-0 rounded-full"
          style={{ background: s.dot }}
          aria-hidden="true"
        />
        <RollWord text={short ? SHORT[status] : STATUS_LABEL[status]} order={SCRIPT_STATUSES.indexOf(status)} color={s.text} />
        <ChevronDown className={`relative w-3.5 h-3.5 opacity-60 group-hover:opacity-100 transition-[opacity,transform] duration-200 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            aria-label={`Status of ${title}`}
            onKeyDown={onMenuKey}
            initial={reduce ? false : { opacity: 0, scale: 0.96, y: up ? 4 : -4 }}
            animate={{ opacity: 1, scale: 1, y: 0, transition: { duration: 0.18, ease: EASE_OUT } }}
            exit={{ opacity: 0, scale: 0.96, transition: { duration: CLOSE_MS / 1000 } }}
            style={{ width: MENU_W, transformOrigin: `${up ? "bottom" : "top"} ${side}` }}
            className={`absolute z-40 p-1 rounded-[10px] bg-surface border border-line shadow-[0_16px_48px_rgb(0_0_0/calc(0.55*var(--c-shade)))] ${
              side === "right" ? "right-0" : "left-0"
            } ${up ? "bottom-full mb-1.5" : "top-full mt-1.5"}`}
          >
            {/* One tick, which moves to the status tapped (every row is as tall as it is) */}
            <span
              className="absolute right-3 top-1 h-9 flex items-center pointer-events-none text-soft transition-transform duration-[160ms] ease-out motion-reduce:transition-none"
              style={{ transform: `translateY(${SCRIPT_STATUSES.indexOf(ticked) * 100}%)` }}
              aria-hidden="true"
            >
              <Check className="w-4 h-4" />
            </span>
            {SCRIPT_STATUSES.map((st, i) => (
              <button
                key={st}
                ref={(el) => {
                  options.current[i] = el;
                }}
                type="button"
                role="menuitemradio"
                aria-checked={st === ticked}
                onClick={() => choose(st)}
                className="w-full h-9 flex items-center px-1.5 rounded-[8px] hover:bg-field focus-visible:bg-field outline-none cursor-pointer"
              >
                <StatusPill status={st} />
              </button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
