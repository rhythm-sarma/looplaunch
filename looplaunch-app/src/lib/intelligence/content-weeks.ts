/**
 * More than one week. The strategy and its scripts are week 1. When the founder asks Loopy for the
 * next week, on either tab, it writes the whole week at once: the plan day by day is the answer on
 * the Strategy tab, its scripts the answer on the Content tab (both marked with ChatMessage.week).
 * The Excel download (content-sheet.ts) puts every week in one file, each below the last.
 *
 * No I/O, so the page and the ask route share it.
 */

import { MIN_PLAN_STEPS } from "@/lib/plan-email/plan";
import { conversationTurns, dayLabel, planDaysFrom, planOf, SCRIPT_FORMAT, withDates } from "./plan";
import type { AskSection, ChatMessage, PlanDay, VideoScript } from "./types";

export interface ContentWeek {
  /** 1 = the plan's own week */
  n: number;
  /** The week's own days, when it has a plan (with their dates, for a strategy with a start date: week 2 is 7 days on) */
  days: PlanDay[];
  /** The days ticked off (0 = the week's first day); only week 1 can be ticked */
  doneDays: number[];
  scripts: VideoScript[];
  /** The days its scripts' `day` numbers point at: its own, or week 1's */
  scriptDays: PlanDay[];
  /** The answers it came from */
  from: string[];
}

// ─── Asking for another week ───

const ANOTHER_WEEK =
  /\b(?:next|another|(?:one|two|2|3) more|more|second|third|fourth|2nd|3rd|4th|following|upcoming|extra|new)\s+(?:weeks?|7[\s-]?days?|seven days?)\b|\bweek\s*(?:[2-9]|two|three|four|five)\b|\b(?:agl[aei]|dusr[ae]|doosr[ae])\s+(?:haft[ae]|week)\b/i;
const ASKS_FOR = /\b(?:write|give|generate|create|make|draft|prepare|plan|suggest|send|share|continue|banao|bana\s?do|likho|chahiye|de\s?do)\b|\b(?:need|want)\b(?! to\b)/i;
/** "When should I post next week?", "Can I film these next week?": a question about it, not a request for it */
const ASKS_ABOUT = /^(?:how|why|when|where|which|who|what|should|is|are|am|does|do i|do we|did|can i|can we|could i|could we|will|if)\b/i;
/** "What should I post next week?", "What's the plan for next week?" want the week itself */
const WHATS_NEXT = /^what(?:['’]?s| is| should| can| could| do| will| to)\b(?!.*\bif\b).{0,20}\b(?:post|film|make|shoot|record|publish|plan|do)\b/i;
/** A change to what they have, not a new week */
const CHANGES = /\b(?:re-?write|change|edit|short(?:en|er)|longer|punchier|better|instead|replace|move|re-?schedule|swap|fix|improve|translate|cancel|delay)\b/i;

const isAboutNextWeek = (text: string) => ANOTHER_WEEK.test(text) && !CHANGES.test(text);

/** "Give me next week's plan", "another week please", "scripts for week 2". */
export function isNextWeekRequest(text: string): boolean {
  const t = text.trim().replace(/^(?:(?:ok(?:ay)?|hey|hi|loopy|please|and|now|so|great|cool|thanks|done)[\s,.!]+)+/i, "");
  if (!isAboutNextWeek(t)) return false;
  if (WHATS_NEXT.test(t)) return true;
  if (ASKS_ABOUT.test(t)) return false;
  // A bare "week 2" or "next week's scripts" is a request too
  return ASKS_FOR.test(t) || (t.split(/\s+/).length <= 6 && !t.includes("?"));
}

// ─── The weeks an analysis has ───

/** Every week of this strategy, in order. Week 1 always comes first, with or without scripts. */
export function contentWeeks(messages: ChatMessage[], strategy: ChatMessage): ContentWeek[] {
  const plan = planOf(strategy);
  const { startDate } = strategy;
  const weeks: ContentWeek[] = [{ n: 1, days: plan.days, doneDays: strategy.doneDays ?? [], scripts: strategy.scripts ?? [], scriptDays: plan.days, from: [strategy.id] }];
  const week = (n: number): ContentWeek => {
    while (weeks.length < n) {
      const m = weeks.length + 1;
      weeks.push({ n: m, days: [], doneDays: [], scripts: [], scriptDays: withDates(plan.days, startDate, m), from: [] });
    }
    return weeks[n - 1];
  };

  const start = messages.findIndex((m) => m.id === strategy.id);
  let planned = 1;
  for (const { question, answer, index } of conversationTurns(messages).turns) {
    if (!answer || index < start) continue;
    // A later week: its plan is on one answer, its scripts on another
    if (answer.week) {
      if (answer.week.strategyId !== strategy.id || answer.week.n < 2) continue;
      const w = week(answer.week.n);
      if (answer.week.days?.length) w.days = w.scriptDays = withDates(answer.week.days, startDate, answer.week.n);
      w.scripts = [...w.scripts, ...(answer.scripts ?? [])];
      w.from.push(answer.id);
      planned = Math.max(planned, answer.week.n);
      continue;
    }
    // A next week planned day by day in the chat, before weeks were written whole
    if (question && isAboutNextWeek(question.content)) {
      const days = planDaysFrom(answer.content, startDate);
      if (days.length < MIN_PLAN_STEPS) continue;
      const w = week(++planned);
      w.days = w.scriptDays = withDates(days, startDate, w.n);
      w.from.push(answer.id);
    }
  }
  // A week nothing was written for has no rows
  return weeks.filter((w) => w.n === 1 || w.scripts.length > 0 || w.days.length > 0);
}

/**
 * The week to write now. On the Strategy tab it's always the one after the last; on the Content
 * tab, a week that was planned without scripts gets them first.
 */
export const weekToWrite = (weeks: ContentWeek[], section: AskSection): number =>
  (section === "content" ? weeks.find((w) => w.n > 1 && w.scripts.length === 0)?.n : undefined) ?? weeks[weeks.length - 1].n + 1;

// ─── The answers that hold a new week ───

/** A week's plan as Loopy's answer on the Strategy tab, day by day like the strategy's own ("**Tuesday 29 Dec:**" when its days have dates). */
export function weekPlanAnswer(days: PlanDay[], n: number, scriptCount: number): string {
  return [
    `Here's week ${n}, day by day. It builds on what you've already done.`,
    `## Week ${n}: 7 days`,
    days.map((d) => `- **${dayLabel(d)}:** ${d.task}`).join("\n"),
    ...(scriptCount ? [`The ${scriptCount === 1 ? "script" : `${scriptCount} scripts`} for week ${n} ${scriptCount === 1 ? "is" : "are"} in the Content section.`] : []),
  ].join("\n\n");
}

const oneLine = (text: string) => text.replace(/\s*\n+\s*/g, " ").trim();

/** One script of a week's answer: "### Script 2: …" with its parts (also used to swap in a changed script, script-change.ts). */
export function weekScriptBlock(s: VideoScript, i: number, days: PlanDay[]): string {
  const day = s.day && days[s.day - 1] ? dayLabel(days[s.day - 1]) : "Any day";
  const shots = s.film.split("\n").map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean);
  const caption = s.caption && [s.caption.firstLine, s.caption.body, s.caption.ask, s.caption.hashtags.join(" ")].map(oneLine).filter(Boolean).join(" ");
  return [
    `### Script ${i + 1}: ${s.title}`,
    "",
    `- **When to post**: ${day}. ${SCRIPT_FORMAT}, ${s.length.toLowerCase()}.`,
    `- **Hook (0-3s)**: ${s.hook}${s.openingShot ? ` On screen: ${s.openingShot}` : ""}`,
    `- **What to say**: ${oneLine(s.say)}`,
    ...(shots.length ? ["- **What to film**:", ...shots.map((shot) => `  - ${shot}`)] : []),
    ...(s.onScreenText ? [`- **On-screen text**: ${s.onScreenText}`] : []),
    ...(s.cta ? [`- **Call to action**: ${s.cta}`] : []),
    ...(caption ? [`- **Caption**: ${caption}`] : []),
  ].join("\n");
}

/** A week's scripts as Loopy's answer, in the shape the chat lays out script by script (answer-scripts.ts). */
export function weekAnswer(scripts: VideoScript[], n: number, days: PlanDay[], planned = false): string {
  const blocks = scripts.map((s, i) => weekScriptBlock(s, i, days));
  return [`Here ${scripts.length === 1 ? "is 1 new script" : `are ${scripts.length} new scripts`} for week ${n}. ${scripts.length === 1 ? "It builds" : "They build"} on the ones you have, so nothing repeats.${planned ? " What to do each day is in the Strategy section." : ""}`, ...blocks].join("\n\n");
}
