"use client";

import type { ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { CalendarDays, Check, ChevronLeft, ChevronRight, RefreshCw } from "lucide-react";
import { SCRIPT_FORMAT } from "@/lib/intelligence/plan";
import { MAX_OPTIONS } from "@/lib/intelligence/script-change";
import type { ScriptChange } from "@/lib/intelligence/types";
import { LoopyMascot } from "@/components/loopy/LoopyMascot";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { ProgressButton } from "@/components/ui/ProgressButton";
import { display } from "./display-font";
import { CaptionBlock } from "./InstagramTools";
import { MARK, SCRIPT_PART, TINT } from "./plan-look";
import { SlowNote } from "./SlowNote";
import { EASE_OUT } from "./tabs";

interface ScriptChangeCardProps {
  change: ScriptChange;
  /** The option on show */
  shown: number;
  onShow: (index: number) => void;
  /** An option is being written into this card */
  writing: boolean;
  /** The option on show is being put into the plan */
  approving: boolean;
  /** Something else is being written: wait for it */
  busy: boolean;
  /** Why the last option couldn't be written */
  error?: string;
  onAnother: () => void;
  onApprove: (index: number) => void;
}

/** One part of a script, as on the Content tab's script cards: its icon and name, then the words. */
function Part({ part, name, children }: { part: keyof typeof SCRIPT_PART; name: string; children: ReactNode }) {
  const { Icon, tone } = SCRIPT_PART[part];
  return (
    <div className={`rounded-[8px] px-4 ${tone ? "py-3.5" : "py-2"}`} style={tone ? { background: TINT[tone] } : undefined}>
      <h5 className="flex items-center gap-2 text-[14px] font-semibold" style={{ color: tone ? MARK[tone] : "var(--c-soft)" }}>
        <Icon className="w-4 h-4 shrink-0" aria-hidden="true" />
        {name}
      </h5>
      <div className="mt-1.5">{children}</div>
    </div>
  );
}

/** A button waiting on something else looks it; one doing its own job keeps its fill (ProgressButton keeps it bright while busy) */
const WAIT = "[&:disabled:not([aria-busy=true])]:opacity-50!";

const STEP = "size-10 pointer-fine:sm:size-8 rounded-full flex items-center justify-center text-body hover:bg-hover hover:text-ink disabled:opacity-40 disabled:cursor-not-allowed disabled:hover:bg-transparent active:scale-90 transition cursor-pointer touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-ink";

/**
 * Loopy's answer to "Change Tuesday's script": a new script laid out like the Content tab's script
 * cards, so it reads as a script to film rather than a chat answer. "Use this script" puts it into the
 * plan; "Write another" adds an option, and the earlier ones stay a step back (‹ ›).
 */
export function ScriptChangeCard({ change, shown, onShow, writing, approving, busy, error, onAnother, onApprove }: ScriptChangeCardProps) {
  const reduce = useReducedMotion();
  const count = change.options.length;
  const approved = change.approved;
  const index = approved ?? Math.min(Math.max(shown, 0), count - 1);
  const option = count > 0 ? change.options[index] : undefined;
  const day = change.dayLabel;
  const dayName = day.split(/[ ,]/)[0];

  if (!option) {
    return writing ? (
      <div className="rounded-[12px] bg-raised px-5 py-5 flex flex-col gap-3">
        <div className="flex items-center gap-3 text-soft">
          <LoopyMascot size={28} mood="float" lazy />
          <LatticeLoader label={`Writing a new script for ${day}`} pattern="orbit" fontSize={14} />
        </div>
        <SlowNote className="empty:hidden" />
      </div>
    ) : (
      <div className="rounded-[12px] bg-raised px-5 py-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-[15px] text-soft text-pretty">{error ?? `Loopy didn't finish the new script for ${day}.`}</p>
        <ProgressButton state="idle" label="Try again" busyLabel="Writing…" doneLabel="Written" icon={<RefreshCw className="w-4 h-4 text-soft" aria-hidden="true" />} onClick={onAnother} seconds={15} disabled={busy} className={WAIT} />
      </div>
    );
  }

  const { script } = option;
  const film = script.film
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
  const full = count >= MAX_OPTIONS;

  return (
    // As wide as a script card reads well, not the whole answer box
    <div className="max-w-[46rem]">
      <div className="flex items-center justify-between gap-3 min-h-10">
        <p className="text-[14px] text-soft">
          A new script for <span className="font-medium text-body">{day}</span>
        </p>
        {approved === undefined && count > 1 ? (
          <div className="flex items-center gap-0.5 -mr-2 shrink-0" role="group" aria-label="Options">
            <button type="button" onClick={() => onShow(index - 1)} disabled={index === 0 || writing || approving} aria-label="Previous option" className={STEP}>
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="min-w-[6.5rem] text-center text-[13px] font-medium text-body tabular-nums" aria-live="polite">
              Option {index + 1} of {count}
            </span>
            <button type="button" onClick={() => onShow(index + 1)} disabled={index === count - 1 || writing || approving} aria-label="Next option" className={STEP}>
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        ) : (
          count > 1 && <span className="text-[13px] font-medium text-body tabular-nums shrink-0">Option {index + 1}</span>
        )}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        <motion.div
          key={index}
          initial={reduce ? { opacity: 0 } : { opacity: 0, x: 10 }}
          animate={{ opacity: 1, x: 0 }}
          exit={reduce ? { opacity: 0 } : { opacity: 0, x: -10 }}
          transition={{ duration: 0.2, ease: EASE_OUT }}
        >
          <p className="mt-2 text-[13px] text-muted">
            {SCRIPT_FORMAT}, {script.length.toLowerCase()}
          </p>
          <h4 className={`${display} mt-1 text-[20px] leading-[1.25] font-semibold text-ink text-balance`}>{script.title}</h4>

          <div className="mt-4 space-y-2">
            <Part part="opening" name="First 3 seconds">
              <p className="text-[17px] leading-snug font-semibold text-ink text-pretty">{script.hook}</p>
              {script.openingShot && <p className="mt-1.5 text-[14px] leading-relaxed text-body text-pretty">{script.openingShot}</p>}
            </Part>
            <Part part="say" name="What to say">
              <p className="text-[15px] leading-[1.65] text-ink whitespace-pre-line text-pretty">{script.say}</p>
            </Part>
            {film.length > 0 && (
              <Part part="film" name="What to film">
                <ol className="space-y-1">
                  {film.map((line, li) => (
                    <li key={li} className="flex gap-2 text-[15px] leading-relaxed text-body">
                      <span className="w-5 shrink-0 text-muted tabular-nums">{li + 1}.</span>
                      <span className="min-w-0 text-pretty">{line}</span>
                    </li>
                  ))}
                </ol>
              </Part>
            )}
            {script.onScreenText && (
              <Part part="screen" name="On-screen text">
                <p className="inline-block rounded-[8px] bg-ink px-2.5 py-1 text-[15px] font-semibold text-page">{script.onScreenText}</p>
              </Part>
            )}
            {script.caption && (
              <Part part="caption" name="Caption">
                <CaptionBlock caption={script.caption} />
              </Part>
            )}
            {script.cta && (
              <Part part="cta" name="Call to action">
                <p className="text-[15px] leading-relaxed text-ink text-pretty">{script.cta}</p>
              </Part>
            )}
          </div>

          {/* What "Your 7 days" will say for that day */}
          {option.day && (
            <div className="mt-4 rounded-[8px] border border-line px-4 py-3">
              <p className="flex items-center gap-2 text-[13px] font-medium text-soft">
                <CalendarDays className="w-4 h-4 shrink-0" aria-hidden="true" />
                {dayName} in Your 7 days
              </p>
              <p className="mt-1.5 text-[15px] font-semibold text-ink text-pretty">{option.day.title}</p>
              <p className="mt-0.5 text-[14px] leading-relaxed text-body text-pretty">{option.day.task}</p>
            </div>
          )}
        </motion.div>
      </AnimatePresence>

      {approved !== undefined ? (
        <div className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-2">
          <span className="inline-flex items-center gap-1.5 h-9 pl-2.5 pr-3.5 rounded-full text-[14px] font-semibold" style={{ background: TINT.green, color: MARK.green }}>
            <Check className="w-4 h-4 shrink-0" aria-hidden="true" />
            In your plan
          </span>
          <span className="text-[14px] text-soft text-pretty">
            {option.day ? `${dayName}'s script and its day in Your 7 days use this one now.` : `${dayName}'s script uses this one now.`}
          </span>
        </div>
      ) : (
        <div className="mt-5">
          <div className="flex flex-wrap items-center gap-2">
            <ProgressButton
              primary
              state={approving ? "busy" : "idle"}
              label="Use this script"
              busyLabel="Putting it in your plan…"
              doneLabel="In your plan"
              icon={<Check className="w-4 h-4" aria-hidden="true" />}
              onClick={() => onApprove(index)}
              seconds={1}
              disabled={busy || writing}
              className={WAIT}
            />
            {!full && (
              <ProgressButton
                state={writing ? "busy" : "idle"}
                label="Write another"
                busyLabel={`Writing option ${count + 1}…`}
                doneLabel="Written"
                icon={<RefreshCw className="w-4 h-4 text-soft" aria-hidden="true" />}
                onClick={onAnother}
                seconds={15}
                disabled={busy || approving}
                className={WAIT}
              />
            )}
          </div>
          {writing && <SlowNote className="mt-3" />}
          {full && !writing && <p className="mt-3 text-[14px] text-soft text-pretty">That&apos;s {MAX_OPTIONS} options. Use one, or pick the day again to start over.</p>}
          {error && !writing && (
            <p className="mt-3 text-[14px] text-danger-soft text-pretty" role="alert">
              {error}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
