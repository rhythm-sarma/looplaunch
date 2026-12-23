/**
 * "Change Tuesday's script" (the founder, 2026-12-23). On the Content tab the only suggestions are
 * one per day that has a script. Asking for one gets a new script offered in a card, with "Use this
 * script" and "Write another" (each option one AI call, gemini.ts writeScriptOption). Using it puts
 * it into the plan everywhere: that day's script (with its own caption; the old hook lab and the
 * checklist status go with the old script), and that day's entry in "Your 7 days" (title, what to
 * do, steps and why), so the mind map, the PDF, the Excel file and the daily emails follow.
 *
 * This is the one exception to "never change the strategy's words", asked for by the founder: only
 * the approved day's entry changes. Every other word of the strategy stays as it was.
 *
 * No I/O, so the page and the route share it.
 */

import { replaceDayLine } from "@/lib/plan-email/plan";
import { contentWeeks, weekScriptBlock, type ContentWeek } from "./content-weeks";
import { cleanDayEntry, cleanScripts, dayLabel, dayName, dayShort, dayShortLabel, planDaysFrom, scriptText, strategyAnswers } from "./plan";
import { shortDate } from "./start-date";
import type { ChatMessage, PlanDay, ScriptChange, ScriptOption, VideoScript } from "./types";

// ─── The chips: one per day that has a script ───

export interface ScriptTarget {
  /** The chip: "Change Tuesday's script", or "Change Tue 22 Dec script" when more than one week has scripts */
  label: string;
  strategyId: string;
  holderId: string;
  scriptId: string;
  week: number;
  day: number;
  /** "Tuesday 22 Dec" */
  dayLabel: string;
  /** Ways of typing it that mean this chip and no other (see normaliseAsk) */
  aliases: string[];
}

const ORDINAL = ["", "", "second", "third", "fourth", "fifth", "sixth"];

/**
 * The scripts that can be changed, in plan order: every script tied to a day, in every week of
 * this strategy. Days without a script have none. With scripts in more than one week, the chips
 * name the date (or the week, for a plan without dates), so two Tuesdays never look the same.
 */
export function scriptChangeTargets(messages: ChatMessage[], strategy: ChatMessage): ScriptTarget[] {
  const weeks = contentWeeks(messages, strategy);
  const byId = new Map(messages.map((m) => [m.id, m]));
  const dayOf = (w: ContentWeek, s: VideoScript) => (s.day ? w.scriptDays[s.day - 1] : undefined);
  const multi = weeks.filter((w) => w.scripts.some((s) => dayOf(w, s))).length > 1;

  const targets: (ScriptTarget & { nth: number })[] = [];
  for (const w of weeks) {
    const seen = new Map<number, number>();
    for (const holderId of w.from) {
      for (const s of byId.get(holderId)?.scripts ?? []) {
        const d = dayOf(w, s);
        if (!d || !s.day) continue;
        const nth = (seen.get(s.day) ?? 0) + 1;
        seen.set(s.day, nth);
        const ord = ORDINAL[nth] ?? `${nth}th`;
        const tail = ord ? `${ord} script` : "script";
        const name = dayName(d.day);
        const label = !multi ? `Change ${name}'s ${tail}` : d.date ? `Change ${dayShortLabel(d)} ${tail}` : `Change week ${w.n} ${name} ${tail}`;
        const full = name.toLowerCase();
        const short = dayShort(d.day).toLowerCase();
        const days = [full, short];
        if (d.date) {
          const [dd, mon] = shortDate(d.date).toLowerCase().split(" ");
          days.push(`${full} ${dd} ${mon}`, `${short} ${dd} ${mon}`, `${dd} ${mon}`);
        }
        if (multi && !d.date) days.push(`week ${w.n} ${full}`, `week ${w.n} ${short}`, `${full} week ${w.n}`);
        targets.push({
          label,
          strategyId: strategy.id,
          holderId,
          scriptId: s.id,
          week: w.n,
          day: s.day,
          dayLabel: multi && !d.date ? `${name}, week ${w.n}` : dayLabel(d),
          aliases: [...new Set([normaliseAsk(label), ...days.map((x) => `change ${x} ${tail}`)])],
          nth,
        });
      }
    }
  }
  return targets.sort((a, b) => a.week - b.week || a.day - b.day || a.nth - b.nth).map(({ nth, ...t }) => (void nth, t));
}

const DAY_WORDS = "monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tue|tues|wed|thu|thur|thurs|fri|sat|sun";

/**
 * A request as plain lowercase words, so "Please rewrite Tuesday's script!" and "change the script
 * for tuesday" both read "change tuesday script".
 */
export function normaliseAsk(text: string): string {
  let t = text
    .toLowerCase()
    .replace(/[’‘`]/g, "'")
    .replace(/'s\b/g, "")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  t = t.replace(/^(?:(?:hey|hi|ok|okay|loopy|please|pls|can you|could you|would you|kindly)\s+)+/, "").replace(/\s+(?:please|pls|thanks|thank you)$/, "");
  t = t.replace(/\b(?:the|my|a|this)\b/g, " ").replace(/\s+/g, " ").trim();
  t = t.replace(/^(?:rewrite|re write|redo|replace|swap|edit|write new|write another|give me new|make new)\b/, "change");
  t = t.replace(new RegExp(`\\b(${DAY_WORDS})s\\b`, "g"), "$1");
  t = t.replace(/\btues\b/g, "tue").replace(/\bthurs?\b/g, "thu");
  t = t.replace(/\b0(\d)\b/g, "$1");
  t = t.replace(/^change script (?:for|of|on) (.+)$/, "change $1 script");
  return t;
}

/** The chip a typed message clearly asks for, or null (anything else stays a normal question). */
export function matchScriptTarget(text: string, targets: ScriptTarget[]): ScriptTarget | null {
  const asked = normaliseAsk(text);
  if (!asked.startsWith("change ") || !asked.endsWith(" script")) return null;
  const exact = targets.filter((t) => normaliseAsk(t.label) === asked);
  if (exact.length === 1) return exact[0];
  const hits = targets.filter((t) => t.aliases.includes(asked));
  return hits.length === 1 ? hits[0] : null;
}

// ─── Finding the script and its day ───

export interface FoundTarget {
  strategy: ChatMessage;
  holder: ChatMessage;
  script: VideoScript;
  /** Where the script sits in its answer's scripts */
  index: number;
  week: ContentWeek;
  /** The day the script is posted on, with its date when the plan has dates */
  dayEntry: PlanDay;
  /** The answer whose words say what to do that day; none for a later week planned without days of its own */
  dayHolder?: ChatMessage;
}

/** The script a change is about, as saved now, or null when it isn't there any more. */
export function findTarget(messages: ChatMessage[], ref: Pick<ScriptChange, "strategyId" | "holderId" | "scriptId" | "week">): FoundTarget | null {
  const strategy = strategyAnswers(messages).find((s) => s.message.id === ref.strategyId)?.message;
  const holder = messages.find((m) => m.id === ref.holderId);
  if (!strategy || !holder) return null;
  if (ref.week === 1 ? holder.id !== strategy.id : holder.week?.strategyId !== strategy.id || holder.week.n !== ref.week) return null;
  const index = holder.scripts?.findIndex((s) => s.id === ref.scriptId) ?? -1;
  const script = holder.scripts?.[index];
  const week = contentWeeks(messages, strategy).find((w) => w.n === ref.week);
  const dayEntry = script?.day && week ? week.scriptDays[script.day - 1] : undefined;
  if (!script || !week || !dayEntry) return null;

  let dayHolder: ChatMessage | undefined;
  if (ref.week === 1) dayHolder = strategy;
  else if (week.days.length) {
    const from = week.from.map((id) => messages.find((m) => m.id === id)).filter((m): m is ChatMessage => Boolean(m));
    // A week written whole keeps its days on the plan's answer; one planned in the chat, in its words
    dayHolder = from.find((m) => m.week?.days?.length) ?? from.find((m) => !m.week && planDaysFrom(m.content, strategy.startDate).some((d) => d.day === dayEntry.day));
  }
  return { strategy, holder, script, index, week, dayEntry, dayHolder };
}

// ─── Writing an option ───

/** What Loopy gets to write one more option (gemini.ts writeScriptOption). */
export interface OptionBrief {
  /** "Tuesday 22 Dec", and what the plan has that day now */
  day: { label: string; title: string; task: string };
  /** The week's other days, so the new one fits between them */
  otherDays: { label: string; title: string; task: string }[];
  /** The script being replaced */
  current: { title: string; hook: string; say: string };
  /** Options already offered: the new one must differ from these too */
  avoid: { title: string; hook: string }[];
  /** The week's other videos, never repeated */
  otherScripts: { title: string; hook: string }[];
  /** Write the day's entry too: false for a later week with no days of its own */
  withDay: boolean;
  week: number;
}

export function optionBrief(found: FoundTarget, change: Pick<ScriptChange, "options">): OptionBrief {
  const { dayEntry, week, script } = found;
  const days = week.days.length ? week.days : week.scriptDays;
  return {
    day: { label: dayLabel(dayEntry), title: dayEntry.title, task: dayEntry.task },
    otherDays: days.filter((d) => d !== dayEntry && d.day !== dayEntry.day).map((d) => ({ label: dayLabel(d), title: d.title, task: d.task })),
    current: { title: script.title, hook: script.hook, say: script.say },
    avoid: change.options.map((o) => ({ title: o.script.title, hook: o.script.hook })),
    otherScripts: week.scripts.filter((s) => s !== script).map((s) => ({ title: s.title, hook: s.hook })),
    withDay: Boolean(found.dayHolder),
    week: week.n,
  };
}

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** Loopy's option, checked: a script that keeps the old one's id and day, and the day's new entry when asked for. Null when it's no use. */
export function cleanScriptOption(raw: unknown, current: VideoScript, withDay: boolean): ScriptOption | null {
  const r = record(raw);
  const [s] = cleanScripts([{ ...record(r.script), day: undefined }], 7);
  if (!s) return null;
  const { day: _day, ...rest } = s;
  void _day;
  const script: VideoScript = { ...rest, id: current.id, ...(current.day ? { day: current.day } : {}) };
  if (!withDay) return { script };
  const day = cleanDayEntry(r.day);
  return day ? { script, day } : null;
}

const same = (a: string, b: string) => a.toLowerCase().replace(/[^a-z0-9]/g, "") === b.toLowerCase().replace(/[^a-z0-9]/g, "");

/** A new option: not the script it replaces and not one already offered (same title or same hook). */
export function isFreshOption(option: ScriptOption, current: VideoScript, change: Pick<ScriptChange, "options">): boolean {
  const before = [current, ...change.options.map((o) => o.script)];
  return !before.some((s) => same(s.title, option.script.title) || same(s.hook, option.script.hook));
}

/** What the proposal answer says as text: copied with its copy button, and what Loopy reads in the thread later. */
export function proposalContent(change: ScriptChange, shown = change.approved ?? change.options.length - 1): string {
  const option = change.options[shown];
  if (!option) return `Loopy is writing a new script for ${change.dayLabel}.`;
  return [
    change.approved === shown
      ? `A new script for ${change.dayLabel} is in the plan now: "${option.script.title}".`
      : `A new script for ${change.dayLabel}, option ${shown + 1}: "${option.script.title}".`,
    "",
    scriptText(option.script),
    ...(option.day ? ["", `${change.dayLabel} in your 7 days: ${option.day.task}`] : []),
  ].join("\n");
}

/** The change with one more option. */
export function withOption(change: ScriptChange, option: ScriptOption): ScriptChange {
  return { ...change, options: [...change.options, option] };
}

/** At most this many options for one change: plenty to choose from, and a cap on what a loop could spend. */
export const MAX_OPTIONS = 6;

// ─── Approving ───

export interface MessagePatch {
  id: string;
  patch: Partial<Omit<ChatMessage, "id" | "role">>;
}

/** A later week's answer with one script's block swapped for the changed one. */
function replaceScriptBlock(content: string, index: number, block: string): string {
  const start = content.search(new RegExp(`^### Script ${index + 1}:`, "m"));
  if (start < 0) return content;
  const next = content.slice(start + 1).search(/\n\n### Script \d+:/);
  const end = next < 0 ? content.length : start + 1 + next;
  return content.slice(0, start) + block + content.slice(end);
}

/**
 * Everything approving an option changes, as patches saved together (store.ts updateMessages):
 * - the script itself, with the new script's own caption, and no hook lab or checklist status
 *   (those belonged to the old one); its id and day stay, and the ticked days aren't touched;
 * - that day's entry in the plan: its line in the "7 DAYS" (only the words after the day), and,
 *   when the plan is laid out, its title, what to do, steps and why. Nothing else in the strategy;
 * - the proposal, marked as the one in the plan.
 * A string says why it can't be done.
 */
export function approveScriptChange(messages: ChatMessage[], answerId: string, optionIndex: number): MessagePatch[] | string {
  const answer = messages.find((m) => m.id === answerId);
  const change = answer?.scriptChange;
  if (!answer || !change) return "That isn't a script Loopy offered.";
  if (change.approved !== undefined) return "That one is already in your plan. Pick the day again to change it.";
  const option = change.options[optionIndex];
  if (!option) return "That option isn't there any more.";
  const found = findTarget(messages, change);
  if (!found) return "That script isn't in your plan any more.";

  const patches = new Map<string, MessagePatch["patch"]>();
  const patch = (m: ChatMessage, p: MessagePatch["patch"]) => patches.set(m.id, { ...patches.get(m.id), ...p });
  const now = (m: ChatMessage): ChatMessage => ({ ...m, ...patches.get(m.id) });

  // The script
  const { status: _status, hookOptions: _hooks, ...fresh } = option.script;
  void _status;
  void _hooks;
  const script: VideoScript = { ...fresh, id: found.script.id, ...(found.script.day ? { day: found.script.day } : {}) };
  patch(found.holder, { scripts: found.holder.scripts!.map((s) => (s.id === script.id ? script : s)) });
  if (change.week > 1) {
    const content = replaceScriptBlock(found.holder.content, found.index, weekScriptBlock(script, found.index, found.week.scriptDays));
    if (content !== found.holder.content) patch(found.holder, { content });
  }

  // That day's entry, and nothing else of the plan
  if (option.day && found.dayHolder) {
    const holder = now(found.dayHolder);
    const i = found.script.day! - 1;
    const entry = (d: PlanDay): PlanDay => {
      const { why: _why, ...keep } = d;
      void _why;
      return { ...keep, title: option.day!.title, task: option.day!.task, steps: option.day!.steps, ...(option.day!.why ? { why: option.day!.why } : {}) };
    };
    const p: MessagePatch["patch"] = { content: replaceDayLine(holder.content, found.dayEntry.day, option.day.task) };
    if (change.week === 1 && holder.plan) p.plan = { ...holder.plan, days: holder.plan.days.map((d, j) => (j === i ? entry(d) : d)) };
    if (change.week > 1 && holder.week?.days?.length) p.week = { ...holder.week, days: holder.week.days.map((d, j) => (j === i ? entry(d) : d)) };
    patch(found.dayHolder, p);
  }

  const approved: ScriptChange = { ...change, approved: optionIndex };
  patch(answer, { scriptChange: approved, content: proposalContent(approved) });
  return [...patches].map(([id, p]) => ({ id, patch: p }));
}
