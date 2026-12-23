/**
 * The analysis page shows a strategy as tabs, not as a chat: Strategy (the plan), Content (its
 * scripts), Mind map and Research, each with its own follow-up questions underneath.
 *
 * A strategy is still one markdown answer from Loopy (src/lib/ai/prompts.ts). Right after it's
 * written, Loopy lays it out as a plan (big idea, what to track, each day's steps, stop and start,
 * the strategy's sections; gemini.ts writeStrategyPlan), and later writes its scripts when the
 * founder asks (writeVideoScripts). Both are kept on the strategy's own message. Until the plan is
 * there, or if writing it fails, planFromMarkdown reads what it can straight from the text.
 *
 * No I/O, so the page and the API routes share it.
 */

import { MIN_PLAN_STEPS, planDayLines } from "@/lib/plan-email/plan";
import { stripDashes, stripMarks } from "./humanize";
import { cleanCaption } from "./instagram";
import { dateOfDay, firstDayOf, isYmd, localYmd, shortDate, weekCodes } from "./start-date";
import type { MindMapBranch, MindMapData, MindMapLeaf } from "./mind-map";
import { isContentQuestion, isContentRedirect } from "./strategy-chat";
import type { AskSection, ChatMessage, HookOption, PlanDay, ScriptStatus, StrategyPlan, VideoScript } from "./types";

// ─── The built-in strategy prompt ───

/** The strategy, generated automatically as soon as research finishes. Loop Launch plans 7 days at a time. */
export const sevenDayPrompt = (company: string) =>
  `Build a prioritized 7-Day execution strategy for ${company}. Focus on fast customer traction, positioning that fits how its buyers really shop, short-form organic content, and the quickest ways to reach those buyers. Fit every step to this kind of business.`;

const SEVEN_DAY_PREFIX = "Build a prioritized 7-Day execution strategy for";
/** The 14-day strategy was retired on 2026-12-09; analyses that asked for one keep it out of sight. */
const RETIRED_PREFIX = "Build a comprehensive 14-Day marketing and growth strategy for";

export type StrategyLabel = "7-day strategy";

/** The label of the strategy a built-in prompt asks for (only the 7-day one is shown). */
export function autoPromptLabel(content: string): StrategyLabel | null {
  return content.startsWith(SEVEN_DAY_PREFIX) ? "7-day strategy" : null;
}

/** A prompt the app sent by itself, not a question anyone typed: the 7-day one, or the retired 14-day one. */
export const isBuiltInPrompt = (content: string) => content.startsWith(SEVEN_DAY_PREFIX) || content.startsWith(RETIRED_PREFIX);

// ─── Strategies and each tab's questions ───

export interface StrategyRef {
  /** Where the answer sits in the conversation */
  index: number;
  message: ChatMessage;
  /** "7-day strategy", or "strategy" for an older analysis */
  label: string;
}

const lastQuestionBefore = (messages: ChatMessage[], index: number) => messages.slice(0, index).findLast((m) => m.role === "user");

/**
 * The strategies in a conversation, oldest first: the answers to the built-in prompts. Analyses
 * from before those prompts fall back to the newest answer that has a day-by-day plan. An answer
 * still arriving (skipId) doesn't count yet.
 */
export function strategyAnswers(messages: ChatMessage[], skipId?: string | null): StrategyRef[] {
  const found = messages.flatMap((message, index) => {
    if (message.role !== "assistant" || message.id === skipId) return [];
    const asked = lastQuestionBefore(messages, index);
    const label = asked ? autoPromptLabel(asked.content) : null;
    return label ? [{ index, message, label }] : [];
  });
  if (found.length) return found;
  for (let index = messages.length - 1; index >= 0; index--) {
    const message = messages[index];
    const asked = lastQuestionBefore(messages, index);
    if (asked && isBuiltInPrompt(asked.content)) continue; // a retired 14-day strategy
    if (message.week) continue; // a later week of the strategy, not the strategy
    if (message.role === "assistant" && message.id !== skipId && planDayLines(message.content).length >= MIN_PLAN_STEPS) {
      return [{ index, message, label: "strategy" }];
    }
  }
  return [];
}

/**
 * The tab a question is listed under. Questions are asked on Strategy and Content only: the mind
 * map (since 2026-12-13) and Research (since 2026-12-19) just show things. Follow-ups from before
 * the tabs, and old mind map ones, belong to Strategy. An old Research question goes where it would
 * be asked now: Content if it's about making content, else Strategy.
 */
export const sectionOf = (message: ChatMessage): AskSection =>
  message.section === "content" || (message.section === "research" && message.role === "user" && isContentQuestion(message.content)) ? "content" : "strategy";

export interface ThreadTurn {
  /** Undefined for an answer saved without its question */
  question?: ChatMessage;
  /** Undefined while it's being written, or if it failed */
  answer?: ChatMessage;
  /** Position of the turn's last message in the conversation */
  index: number;
  section: AskSection;
}

/**
 * The conversation as question-and-answer turns, without the strategies themselves (the built-in
 * prompts and their answers, which the tabs show as the plan; a retired 14-day one stays hidden).
 */
export function conversationTurns(messages: ChatMessage[]): { turns: ThreadTurn[]; strategyIds: Set<string> } {
  const strategies = strategyAnswers(messages);
  const strategyIds = new Set(strategies.map((s) => s.message.id));
  const turns: ThreadTurn[] = [];
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i];
    if (message.role === "user") {
      const next = messages[i + 1];
      const answer = next?.role === "assistant" ? next : undefined;
      // A built-in prompt, or a question whose answer is a strategy, isn't a tab's question.
      if (isBuiltInPrompt(message.content) || (answer && strategyIds.has(answer.id))) {
        if (answer) i++;
        continue;
      }
      turns.push({ question: message, answer, index: answer ? i + 1 : i, section: sectionOf(message) });
      if (answer) i++;
    } else if (!strategyIds.has(message.id)) {
      turns.push({ answer: message, index: i, section: sectionOf(message) });
    }
  }
  return { turns, strategyIds };
}

/** One tab's questions and answers, oldest first. */
export function sectionThread(messages: ChatMessage[], section: AskSection): ThreadTurn[] {
  return conversationTurns(messages).turns.filter((turn) => turn.section === section);
}

/**
 * What Loopy sees as the conversation when a question comes from one tab: the strategies (with
 * the prompts that asked for them) and that tab's own questions and answers, in order. Questions
 * from the other tab stay out, so each tab's answers build on its own thread, and so do the ones
 * Loopy only sent to the Content section: nothing was answered there.
 */
export function historyFor(messages: ChatMessage[], section: AskSection): ChatMessage[] {
  const { turns } = conversationTurns(messages);
  const elsewhere = new Set<string>();
  for (const turn of turns) {
    if (turn.section === section && !isContentRedirect(turn.answer)) continue;
    if (turn.question) elsewhere.add(turn.question.id);
    if (turn.answer) elsewhere.add(turn.answer.id);
  }
  return messages.filter((m) => !elsewhere.has(m.id));
}

// ─── Deleting a question ───

const strategyKey = (messages: ChatMessage[]) => strategyAnswers(messages).map((s) => s.message.id).join(" ");

/**
 * The messages that deleting one follow-up removes (the founder, 2026-12-22: a delete button on every
 * follow-up, and deleting a question deletes Loopy's answer too): a question with everything Loopy said
 * to it, up to the next question (its answer, and any older retry saved after it), or an answer saved
 * without its question. Null when the id isn't a follow-up: a strategy, the prompt that asked for it,
 * or anything not in the conversation. The strategies hold the plan, the scripts and the ticked days,
 * so a delete that would change which answers are strategies (an answer left behind could take a
 * strategy's place) removes nothing either.
 */
export function followUpToDelete(messages: ChatMessage[], messageId: string): string[] | null {
  const { turns, strategyIds } = conversationTurns(messages);
  const turn = turns.find((t) => t.question?.id === messageId || t.answer?.id === messageId);
  if (!turn) return null;
  const ids: string[] = [];
  if (turn.question) {
    const at = messages.indexOf(turn.question);
    ids.push(turn.question.id);
    for (let i = at + 1; i < messages.length && messages[i].role === "assistant" && !strategyIds.has(messages[i].id); i++) ids.push(messages[i].id);
  } else if (turn.answer) {
    ids.push(turn.answer.id);
  }
  const gone = new Set(ids);
  return strategyKey(messages) === strategyKey(messages.filter((m) => !gone.has(m.id))) ? ids : null;
}

/**
 * Messages taken out of a conversation, put back where they were (each after the message that came
 * before it then), for a delete the server refused. Anything added meanwhile stays.
 */
export function putBack(current: ChatMessage[], before: ChatMessage[], ids: Iterable<string>): ChatMessage[] {
  const back = new Set(ids);
  const out = current.filter((m) => !back.has(m.id));
  before.forEach((message, i) => {
    if (!back.has(message.id)) return;
    let at = 0;
    for (let j = i - 1; j >= 0; j--) {
      const k = out.findIndex((m) => m.id === before[j].id);
      if (k >= 0) {
        at = k + 1;
        break;
      }
    }
    out.splice(at, 0, message);
  });
  return out;
}

// ─── Plans ───

const DAY_NAMES: Record<string, string> = { MON: "Monday", TUE: "Tuesday", WED: "Wednesday", THU: "Thursday", FRI: "Friday", SAT: "Saturday", SUN: "Sunday" };

/** "MON" → "Monday" */
export const dayName = (day: string) => DAY_NAMES[day] ?? day;
/** "MON" → "Mon" */
export const dayShort = (day: string) => (DAY_NAMES[day] ?? day).slice(0, 3);

/** A day as the page names it: "Tuesday 22 Dec" when the plan has dates (start-date.ts), else "Tuesday". */
export const dayLabel = (d: Pick<PlanDay, "day" | "date">) => (d.date ? `${dayName(d.day)} ${shortDate(d.date)}` : dayName(d.day));
/** "Tue 22 Dec", or "Tue" for a plan without dates. */
export const dayShortLabel = (d: Pick<PlanDay, "day" | "date">) => (d.date ? `${dayShort(d.day)} ${shortDate(d.date)}` : dayShort(d.day));

/** A week's days with their real dates, for a strategy with a start date (week 1 is its own week). Unchanged without one. */
export function withDates(days: PlanDay[], startDate: string | undefined, week = 1): PlanDay[] {
  if (!isYmd(startDate)) return days;
  return days.map((d) => {
    const date = dateOfDay(startDate, d.day, week);
    return date ? { ...d, date } : d;
  });
}

/** One line of plain text: Loopy sometimes writes markdown inside its JSON, and the page shows the stars. */
const oneLine = (value: unknown, max: number): string =>
  typeof value === "string" ? stripMarks(stripDashes(value.replace(/\s+/g, " ").trim())).slice(0, max).trim() : "";

/** Keeps line breaks (a script reads better that way), tidies the rest. */
const multiLine = (value: unknown, max: number): string =>
  typeof value === "string"
    ? stripDashes(
        value
          .replace(/\r/g, "")
          .split("\n")
          .map((line) => line.replace(/[ \t]+/g, " ").trim())
          .join("\n")
          .replace(/\n{3,}/g, "\n\n")
          .trim()
      ).slice(0, max)
    : "";

const lines = (value: unknown, maxItems: number, max: number): string[] =>
  (Array.isArray(value) ? value : []).map((v) => oneLine(v, max)).filter(Boolean).slice(0, maxItems);

const record = (value: unknown): Record<string, unknown> => (value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** Words a short title shouldn't end on ("Rewrite your bio and" reads cut off). */
const TRAILING = /^(?:and|or|the|a|an|to|of|for|with|your|in|on|at|by|from|that|their|our|its|into|about|how|what|&)$/i;
/** Where a step's main action usually ends: "Rewrite your bio | and pin three posts" */
const BREAK = /^(?:and|to|about|in|for|with|by|on|at|showing|so|from|into|that|while|using|until)$/i;

const balanced = (text: string) => (text.match(/"/g)?.length ?? 0) % 2 === 0;

/** The first few words of a step, for the week strip when Loopy hasn't titled the day. */
export function shortTitle(step: string, words = 6): string {
  const parts = step.replace(/\*\*|__|`/g, "").split(/\s+/).filter(Boolean);
  let end = Math.min(parts.length, words);
  for (let i = 3; i < Math.min(parts.length, words + 1); i++) {
    if (BREAK.test(parts[i].replace(/[,.;:!?"]+$/, ""))) {
      end = i;
      break;
    }
    if (/[,;:]$/.test(parts[i - 1]) && balanced(parts.slice(0, i).join(" "))) {
      end = i;
      break;
    }
  }
  const head = parts.slice(0, end);
  while (head.length > 2 && TRAILING.test(head[head.length - 1].replace(/[,.;:!?]+$/, ""))) head.pop();
  let text = head.join(" ").replace(/[,.;:!?]+$/, "");
  if (!balanced(text)) text = text.replace(/"/g, "");
  return text || step;
}

/**
 * The strategy's days as the plan starts them: each day's line, word for word, in the order its
 * week runs (from the start date's weekday, or Monday for analyses without one).
 */
export function planDaysFrom(markdown: string, startDate?: string): PlanDay[] {
  return planDayLines(stripDashes(markdown), firstDayOf(startDate)).map(({ day, step }) => ({ day, task: step, title: shortTitle(step), steps: [] }));
}

/**
 * Loopy's plan, checked field by field. The days always follow the strategy's own "7 DAYS" lines
 * (so the tabs, the daily emails and the PDF agree); Loopy only adds their titles, minutes, steps
 * and why. Null if it isn't a plan at all.
 */
export function cleanPlan(raw: unknown, days: PlanDay[]): StrategyPlan | null {
  const r = record(raw);
  if (!Object.keys(r).length || days.length === 0) return null;

  const byNumber = new Map<number, Record<string, unknown>>();
  for (const d of Array.isArray(r.days) ? r.days : []) {
    const day = record(d);
    if (typeof day.n === "number") byNumber.set(Math.round(day.n), day);
  }
  const planDays = days.map((d, i): PlanDay => {
    const x = byNumber.get(i + 1) ?? {};
    const minutes = typeof x.minutes === "number" && x.minutes >= 5 && x.minutes <= 480 ? Math.round(x.minutes / 5) * 5 : undefined;
    return {
      day: d.day,
      task: d.task,
      title: oneLine(x.title, 48) || d.title,
      minutes,
      steps: lines(x.steps, 5, 280),
      why: oneLine(x.why, 300) || undefined,
    };
  });

  const big = record(r.bigIdea);
  const north = record(r.northStar);
  const kill = record(r.killSignal);
  const line = oneLine(big.line, 160);
  const metric = oneLine(north.metric, 160);
  const signal = oneLine(kill.signal, 200);
  const sections = (Array.isArray(r.sections) ? r.sections : [])
    .map((s) => ({ title: oneLine(record(s).title, 60), body: multiLine(record(s).body, 900) }))
    .filter((s) => s.title && s.body)
    .slice(0, 6);

  return {
    bigIdea: line ? { line, detail: oneLine(big.detail, 400) || undefined } : undefined,
    northStar: metric ? { metric, how: oneLine(north.how, 300) || undefined } : undefined,
    killSignal: signal ? { signal, action: oneLine(kill.action, 300) || undefined } : undefined,
    days: planDays,
    stop: lines(r.stop, 5, 240),
    start: lines(r.start, 5, 240),
    sections,
    source: "ai",
  };
}

/**
 * The days of a later week, as Loopy wrote them with its scripts. Empty when they aren't a week's
 * plan. They run in the same order as the strategy's own week: from the start date's weekday, so a
 * week that started on Tuesday 22 December is followed by Tuesday 29 December to Monday 4 January.
 */
export function cleanWeekDays(raw: unknown, startDate?: string): PlanDay[] {
  const list = record(raw).days;
  const week = weekCodes(firstDayOf(startDate));
  const days = (Array.isArray(list) ? list : []).slice(0, 7).map((item, i): PlanDay => {
    const d = record(item);
    const task = oneLine(d.task, 400);
    const minutes = typeof d.minutes === "number" && d.minutes >= 5 && d.minutes <= 480 ? Math.round(d.minutes / 5) * 5 : undefined;
    return { day: week[i], task, title: oneLine(d.title, 48) || shortTitle(task), minutes, steps: lines(d.steps, 5, 280), why: oneLine(d.why, 300) || undefined };
  });
  return days.length >= MIN_PLAN_STEPS && days.every((d) => d.task) ? days : [];
}

/** One day's entry as Loopy rewrote it to match a new script (script-change.ts), or null without a task. */
export function cleanDayEntry(raw: unknown): Pick<PlanDay, "title" | "task" | "steps" | "why"> | null {
  const d = record(raw);
  const task = oneLine(d.task, 400);
  if (!task) return null;
  return { title: oneLine(d.title, 48) || shortTitle(task), task, steps: lines(d.steps, 5, 280), why: oneLine(d.why, 300) || undefined };
}

const plain = (text: string) =>
  stripMarks(
    text
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/`/g, "")
      .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "")
      .replace(/^#+\s*/, "")
      .replace(/\s+/g, " ")
      .trim()
  );

const HEADING = /^\s*(#{1,6})\s+(.*)$/;
const LIST_ITEM = /^\s*(?:[-*•]|\d+[.)])\s+/;
/** "**STOP:**", "**Start doing**: post daily", "- **STOP:** Posting random photos" */
const BOLD_LABEL = /^(?:[-*•]|\d+[.)])?\s*(?:\*\*|__)\s*(stop|start)(?:\s+doing)?\s*:?\s*(?:\*\*|__)\s*:?\s*(.*)$/i;
/** "STOP:", "Start doing: post daily" (a colon, so "Start with your bio" isn't one) */
const COLON_LABEL = /^(stop|start)(?:\s+doing)?\s*:\s*(.*)$/i;
/** "### STOP", "## Start doing" */
const HEADING_LABEL = /^(stop|start)(?:\s+doing)?:?$/i;

/** A STOP or START label on this line, and any item written after it. */
function groupLabel(line: string): { group: "stop" | "start"; rest: string } | null {
  const heading = HEADING.exec(line);
  if (heading) {
    const title = plain(heading[2]);
    return HEADING_LABEL.test(title) ? { group: title.slice(0, 4).toLowerCase() === "stop" ? "stop" : "start", rest: "" } : null;
  }
  const m = BOLD_LABEL.exec(line) ?? COLON_LABEL.exec(line);
  return m ? { group: m[1].toLowerCase() as "stop" | "start", rest: plain(m[2] || "") } : null;
}

/** The STOP and START lists, wherever the strategy put them. */
function stopStart(text: string): { stop: string[]; start: string[] } {
  const out = { stop: [] as string[], start: [] as string[] };
  let group: "stop" | "start" | null = null;
  let collected = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(line)) {
      group = null;
      continue;
    }
    const heading = HEADING.exec(line);
    // "## STOP / START" names both: the lists come under it.
    if (heading && /\bstop\b/i.test(heading[2]) && /\bstart\b/i.test(heading[2])) {
      group = null;
      continue;
    }
    const label = groupLabel(line);
    if (label) {
      group = label.group;
      collected = 0;
      if (label.rest) {
        out[group].push(label.rest);
        collected++;
      }
      continue;
    }
    if (heading) {
      group = null;
      continue;
    }
    if (!group) continue;
    if (LIST_ITEM.test(line)) {
      const item = plain(line);
      if (item) {
        out[group].push(item);
        collected++;
      }
    } else if (collected > 0) {
      // A paragraph after the list ends it.
      group = null;
    }
  }
  return { stop: out.stop.slice(0, 5).map((s) => s.slice(0, 240)), start: out.start.slice(0, 5).map((s) => s.slice(0, 240)) };
}

/** The number to track and the kill signal, which every strategy ends with. */
function tracking(text: string): Pick<StrategyPlan, "northStar" | "killSignal"> {
  let metric = "";
  let signal = "";
  const all = text.split(/\r?\n/);
  const after = (i: number, m: RegExpExecArray) => {
    const rest = plain(all[i].slice(m.index + m[0].length).replace(/^[\s*_]*[:\-]?[\s*_]*/, ""));
    if (rest) return rest;
    // "### Kill signal" with the text on the next line
    const next = all.slice(i + 1).find((l) => l.trim());
    return next && !HEADING.test(next) ? plain(next) : "";
  };
  all.forEach((line, i) => {
    let m: RegExpExecArray | null;
    if (!signal && (m = /kill signal/i.exec(line))) signal = after(i, m);
    else if (!metric && (m = /\b(?:north star|kpi|number to track|metric to track|key metric|one number)\b[^:]*/i.exec(line)) && /:/.test(line.slice(m.index))) {
      metric = after(i, m);
    }
  });
  return {
    northStar: metric ? { metric: metric.slice(0, 160) } : undefined,
    killSignal: signal ? { signal: signal.slice(0, 200) } : undefined,
  };
}

const SKIP_SECTION = /\b7[\s-]*days?\b|\bstop\b|\bstart\b|kill signal|\bkpi\b|track|north star|next step/i;

/** The strategy's other headed sections, as they're written. */
function headedSections(text: string): StrategyPlan["sections"] {
  const sections: StrategyPlan["sections"] = [];
  let current: { title: string; body: string[] } | null = null;
  const close = () => {
    if (!current) return;
    const body = current.body.join("\n").trim();
    if (body && !SKIP_SECTION.test(current.title)) sections.push({ title: current.title.slice(0, 60), body: body.slice(0, 1200) });
    current = null;
  };
  for (const raw of text.split(/\r?\n/)) {
    const heading = HEADING.exec(raw);
    if (heading) {
      close();
      current = { title: plain(heading[2]).replace(/[:：]$/, ""), body: [] };
      continue;
    }
    if (current && !/^\s*\*\*next step/i.test(raw)) current.body.push(raw);
  }
  close();
  return sections.slice(0, 6);
}

/** Where to cut a text that runs past `max`: after its last break (a comma, a full stop) from `min` on, or else between two words. */
function cutAt(text: string, max: number, min: number, breaks: RegExp): number {
  if (text.length <= max) return text.length;
  const head = text.slice(0, max + 1);
  const stop = [...head.matchAll(breaks)].map((m) => m.index + 1).filter((i) => i >= min && i <= max).at(-1);
  const space = head.lastIndexOf(" ");
  return stop ?? (space > 0 ? space : max);
}

/** The opening paragraph, when a strategy has one before its first heading: its first sentence, then the rest. */
function opening(text: string): StrategyPlan["bigIdea"] {
  const para: string[] = [];
  for (const raw of text.split(/\r?\n/)) {
    if (HEADING.test(raw) || LIST_ITEM.test(raw)) break;
    if (raw.trim()) para.push(raw.trim());
    else if (para.length) break;
  }
  const text1 = plain(para.join(" "));
  if (!text1) return undefined;
  const sentence = /^(.{20,160}?[.!?])(\s|$)/.exec(text1);
  // A first sentence too long for a headline stops at its last comma, and the rest of it follows as the detail.
  const line = sentence ? sentence[1] : text1.slice(0, cutAt(text1, 160, 40, /[,;:](?=\s)/g));
  const detail = text1.slice(line.length).trim();
  return { line, detail: detail.slice(0, cutAt(detail, 400, 120, /[.!?](?=\s)/g)) || undefined };
}

/** What the tabs can show from the strategy's text alone: before Loopy's plan arrives, or if it can't be written. */
export function planFromMarkdown(markdown: string, startDate?: string): StrategyPlan {
  const text = stripDashes(markdown);
  return {
    bigIdea: opening(text),
    ...tracking(text),
    days: planDaysFrom(text, startDate),
    ...stopStart(text),
    sections: headedSections(text),
    source: "parsed",
  };
}

/**
 * A saved plan with any markdown stars taken out of the words the tabs show as plain text. Plans
 * saved before the cleaning (Kuaster's Monday ended in '…automatically."*).') read cleanly too.
 * The strategy's sections are markdown on purpose and stay as they are.
 */
function tidyPlan(plan: StrategyPlan): StrategyPlan {
  const t = (text: string) => stripMarks(text);
  const opt = (text: string | undefined) => (text === undefined ? undefined : stripMarks(text));
  return {
    ...plan,
    bigIdea: plan.bigIdea && { line: t(plan.bigIdea.line), detail: opt(plan.bigIdea.detail) },
    northStar: plan.northStar && { metric: t(plan.northStar.metric), how: opt(plan.northStar.how) },
    killSignal: plan.killSignal && { signal: t(plan.killSignal.signal), action: opt(plan.killSignal.action) },
    days: plan.days.map((d) => ({ ...d, task: t(d.task), title: t(d.title), steps: d.steps.map(t), why: opt(d.why) })),
    stop: plan.stop.map(t),
    start: plan.start.map(t),
  };
}

/**
 * The plan to show for a strategy answer: Loopy's when written, else read from the text. A strategy
 * written for a chosen start date gets each day's real date (never saved: worked out from the date).
 */
export function planOf(message: ChatMessage): StrategyPlan {
  const plan = message.plan ? tidyPlan(message.plan) : planFromMarkdown(message.content, message.startDate);
  return isYmd(message.startDate) ? { ...plan, days: withDates(plan.days, message.startDate) } : plan;
}

/**
 * The next day to do, or -1 when every day is done. For a plan with dates it follows the calendar:
 * the first day not ticked off from today on (day 1 before the plan starts), falling back to the
 * first one not ticked off once those days have passed. Without dates, the first not ticked off.
 * `today` is the browser's own date (start-date.ts localYmd).
 */
export function nextDayIndex(plan: StrategyPlan, done: number[] | undefined, today = localYmd()): number {
  const ticked = new Set(done ?? []);
  const fromToday = plan.days.findIndex((d, i) => !ticked.has(i) && d.date !== undefined && d.date >= today);
  return fromToday >= 0 ? fromToday : plan.days.findIndex((_, i) => !ticked.has(i));
}

/** The plan day that falls on today's date, or -1 (always -1 for a plan without dates). */
export const todayIndex = (plan: StrategyPlan, today = localYmd()) => plan.days.findIndex((d) => d.date === today);

// ─── Scripts ───

/**
 * Every script is an Instagram Reel (the founder, 2026-12-19: "remove the shorts from the content
 * page, only reel is good"). Scripts saved before that can hold a `format` of "Short" or "TikTok":
 * nothing reads it, so they show as Reels too, with their words as they were.
 */
export const SCRIPT_FORMAT = "Reel";

/** Loopy's scripts, checked field by field; each needs a title, a hook and what to say. */
export function cleanScripts(raw: unknown, dayCount: number): VideoScript[] {
  const r = record(raw);
  const list = Array.isArray(raw) ? raw : Array.isArray(r.scripts) ? r.scripts : [];
  const scripts: VideoScript[] = [];
  for (const item of list) {
    const s = record(item);
    const title = oneLine(s.title, 90);
    const hook = oneLine(s.hook, 240);
    const say = multiLine(s.say, 1000);
    if (!title || !hook || !say) continue;
    const day = typeof s.day === "number" && s.day >= 1 && s.day <= dayCount ? Math.round(s.day) : undefined;
    scripts.push({
      id: `s${scripts.length + 1}`,
      length: oneLine(s.length, 30) || "About 30 seconds",
      title,
      hook,
      openingShot: oneLine(s.openingShot, 300),
      say: stripMarks(say),
      film: stripMarks(multiLine(s.film, 700)),
      onScreenText: oneLine(s.onScreenText, 120),
      cta: oneLine(s.cta, 160),
      day,
      caption: cleanCaption(s.caption),
    });
    if (scripts.length === 6) break;
  }
  return scripts;
}

/** One script as text, for the clipboard. */
export function scriptText(s: VideoScript): string {
  return [
    `${s.title} (${SCRIPT_FORMAT}, ${s.length.toLowerCase()})`,
    `Hook (first 3 seconds): ${s.hook}`,
    s.openingShot ? `On screen: ${s.openingShot}` : "",
    `What to say: ${s.say}`,
    s.film ? `What to film: ${s.film}` : "",
    s.onScreenText ? `On-screen text: ${s.onScreenText}` : "",
    s.cta ? `Call to action: ${s.cta}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

/**
 * The day on each script's card: "Tuesday" ("Tuesday 22 Dec" for a plan with dates), or "Tuesday,
 * video 1 of 2" when the plan puts more than one video on a day, so two cards that both say
 * Tuesday read as a pair, not a mistake.
 */
export function scriptDayLabels(scripts: VideoScript[], plan: StrategyPlan): Record<string, string> {
  const byDay = new Map<number, string[]>();
  for (const s of scripts) if (s.day) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s.id]);
  const labels: Record<string, string> = {};
  for (const [day, ids] of byDay) {
    const name = plan.days[day - 1] ? dayLabel(plan.days[day - 1]) : `Day ${day}`;
    ids.forEach((id, i) => {
      labels[id] = ids.length > 1 ? `${name}, video ${i + 1} of ${ids.length}` : name;
    });
  }
  return labels;
}

// ─── The Content checklist ───

/**
 * Each script's progress, from the Content tab's checklist (added 2026-12-13 after the team
 * showed a Notion content calendar): to film, editing, ready to post, posted. Saved on the
 * script, so the mind map, the PDF and Loopy see the same progress.
 */
export const SCRIPT_STATUSES: readonly ScriptStatus[] = ["todo", "editing", "ready", "posted"];

export const STATUS_LABEL: Record<ScriptStatus, string> = {
  todo: "To film",
  editing: "Editing",
  ready: "Ready to post",
  posted: "Posted",
};

export const statusOf = (s: VideoScript): ScriptStatus => s.status ?? "todo";

/** A status sent by the page, or null when it isn't one. */
export const cleanStatus = (value: unknown): ScriptStatus | null =>
  SCRIPT_STATUSES.find((s) => s === value) ?? null;

/** How many scripts are at each status. */
export function statusCounts(scripts: VideoScript[]): Record<ScriptStatus, number> {
  const counts: Record<ScriptStatus, number> = { todo: 0, editing: 0, ready: 0, posted: 0 };
  for (const s of scripts) counts[statusOf(s)]++;
  return counts;
}

/** "1 posted, 1 ready to post, 3 to film": the statuses in use, furthest along first. */
export function statusSummary(scripts: VideoScript[]): string {
  const counts = statusCounts(scripts);
  return [...SCRIPT_STATUSES]
    .reverse()
    .filter((s) => counts[s] > 0)
    .map((s) => `${counts[s]} ${STATUS_LABEL[s].toLowerCase()}`)
    .join(", ");
}

const cap = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The script with its new status; "todo" clears the field, since unset already means it. */
export const withStatus = (s: VideoScript, status: ScriptStatus): VideoScript => {
  const { status: _old, ...rest } = s;
  void _old;
  return status === "todo" ? rest : { ...rest, status };
};

/** The parts of a script its hook lab changes */
export type ScriptOpening = Pick<VideoScript, "hook" | "onScreenText" | "hookOptions">;

/**
 * The script opening with a hook from its hook lab, or null if there's no such hook. The old
 * opening takes its place in the options, so it can always be swapped back. The page shows this
 * at once and the server saves the same thing.
 */
export function swapHook<S extends ScriptOpening>(script: S, index: number): S | null {
  const choice = script.hookOptions?.[index];
  if (!choice) return null;
  const previous: HookOption = { formula: "The opening before", hook: script.hook, onScreenText: script.onScreenText, why: "" };
  return {
    ...script,
    hook: choice.hook,
    onScreenText: choice.onScreenText || script.onScreenText,
    hookOptions: script.hookOptions!.map((o, i) => (i === index ? previous : o)),
  };
}

// ─── One set of scripts ───

/**
 * Scripts live in one place, the Content tab, so every tab talks about the same videos. On
 * 2026-12-13 the team found Apple's Strategy tab showing 4 scripts Loopy wrote in chat and the
 * Content tab 5 different ones. A request to write scripts from the Strategy tab gets a reply that
 * points to the Content tab instead (strategy-chat.ts), and Loopy is told about the saved ones.
 */

const SCRIPT_FIELD = /\b(?:opening shot|what to say|on-screen text|what to film|call to action|voiceover)\b/gi;
const SCRIPT_HEADING = /^\s*(?:#{1,4}\s*|\*\*\s*|[-*•]\s*\*\*\s*)?(?:script|video|reel|short)\s*#?\s*\d/gim;

/** An answer that is a set of scripts written in chat (numbered "Script 1:" blocks with their parts). */
export function isScriptSet(content: string): boolean {
  return (content.match(SCRIPT_FIELD)?.length ?? 0) >= 5 && (content.match(SCRIPT_HEADING)?.length ?? 0) >= 1;
}

/**
 * The scripts Loopy already wrote in chat for this analysis (before the Content tab had them), so
 * the Content tab's scripts keep those videos instead of starting over. Empty when there are none.
 */
export function chatScripts(messages: ChatMessage[], max = 6000): string {
  const { strategyIds } = conversationTurns(messages);
  return messages
    .filter((m) => m.role === "assistant" && !strategyIds.has(m.id) && isScriptSet(m.content))
    .map((m) => stripDashes(m.content).trim())
    .join("\n\n")
    .slice(0, max);
}

// ─── Mind map ───

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

/**
 * The plan as a mind map, the way the founder's demo drew it (2026-12-08): the business in the
 * middle; what the plan rests on to its left (the strategy's parts; stop, start and what to
 * track); what to do to its right (the days and the scripts). Every point links to its place in
 * the other tabs, and the map only shows what they hold: a day ticked off there is ticked here,
 * a hook swapped on the Content tab is the hook here.
 */
export function mindMapFromPlan(plan: StrategyPlan, scripts: VideoScript[] | undefined, root: string, doneDays: number[] = []): MindMapData {
  const done = new Set(doneDays);
  const next = nextDayIndex(plan, doneDays);
  const branches: MindMapBranch[] = [];

  if (plan.sections.length) {
    branches.push({
      side: "left",
      kind: "strategy",
      label: "Strategy",
      detail: `What the ${plan.days.length || 7} days are built on: ${plan.sections.map((s) => s.title.toLowerCase()).join(", ")}.`,
      leaves: plan.sections.map((s, i) => ({ kind: "part", label: s.title, detail: plain(s.body.replace(/\n+/g, " ")), link: { tab: "strategy", section: i } })),
    });
  }

  const rules: MindMapLeaf[] = [];
  if (plan.stop.length) rules.push({ kind: "stop", label: "Stop", title: "What to stop", list: plan.stop, link: { tab: "strategy", part: "stop-start" } });
  if (plan.start.length) rules.push({ kind: "start", label: "Start", title: "What to start", list: plan.start, link: { tab: "strategy", part: "stop-start" } });
  if (plan.northStar || plan.killSignal) {
    rules.push({
      kind: "track",
      label: "Track and adjust",
      title: "What to track",
      list: [
        plan.northStar ? `North Star: ${[plan.northStar.metric, plan.northStar.how].filter(Boolean).join(". ")}` : "",
        plan.killSignal ? `Kill signal: ${[plan.killSignal.signal, plan.killSignal.action].filter(Boolean).join(". ")}` : "",
      ].filter(Boolean),
      link: { tab: "strategy", part: "track" },
    });
  }
  if (rules.length) {
    branches.push({ side: "left", kind: "rules", label: "Stop / Start", detail: "What to drop, what to begin, and the number that tells you it's working.", leaves: rules });
  }

  if (plan.days.length) {
    const doneCount = plan.days.filter((_, i) => done.has(i)).length;
    branches.push({
      side: "right",
      kind: "days",
      label: `${plan.days.length}-day plan`,
      detail: `${plan.days.length} short tasks, one a day. ${doneCount} of ${plan.days.length} done.`,
      leaves: plan.days.map((d, i) => ({
        kind: "day",
        label: `${dayShortLabel(d)} · ${d.title}`,
        title: `${dayLabel(d)}: ${d.title}`,
        detail: d.task,
        list: d.steps.length ? d.steps : undefined,
        note: d.why ? `Why it matters: ${d.why}` : undefined,
        done: done.has(i),
        next: i === next,
        link: { tab: "strategy", day: i },
      })),
    });
  }

  const dayLabels = scriptDayLabels(scripts ?? [], plan);
  branches.push({
    side: "right",
    kind: "content",
    label: "Content",
    detail: scripts?.length
      ? `${scripts.length} scripts, each with a hook, the words to say, the shots and a caption. ${cap(statusSummary(scripts))}.`
      : "No scripts yet. Loopy writes 4 to 6 short videos for this plan on the Content tab.",
    leaves: scripts?.length
      ? scripts.map((s) => ({
          kind: "script",
          label: s.title,
          meta: [SCRIPT_FORMAT, s.length, dayLabels[s.id], STATUS_LABEL[statusOf(s)]].filter(Boolean).join(" · "),
          detail: `Hook: ${s.hook}`,
          note: s.openingShot ? `Opening shot: ${s.openingShot}` : undefined,
          done: statusOf(s) === "posted",
          link: { tab: "content", script: s.id },
        }))
      : [{ kind: "write", label: "Write your scripts", detail: "Slide to write them on the Content tab. They show up here once they're written.", link: { tab: "content" } }],
  });

  return {
    root: cut(root, 40),
    summary: plan.bigIdea ? [plan.bigIdea.line, plan.bigIdea.detail].filter(Boolean).join(" ") : undefined,
    branches,
  };
}

// ─── What a question's tab shows, for Loopy ───

/**
 * The Strategy tab's own rule, for the questions strategy-chat.ts doesn't catch by itself. A week
 * runs in the strategy's own order: Monday to Sunday, or from the weekday the founder started on.
 */
const strategyOnly = (startDate?: string) => {
  const week = weekCodes(firstDayOf(startDate));
  return `This tab is for strategy only: positioning, buyers, pricing, competitors, channels, budget, offers and the order to do things in.
- If the question is about making content (what to film, write, caption or post), don't answer it here. Reply with one short line, like: "You can ask me about that in the Content section." No ideas, no hooks, no script, and leave followUpQuestions empty.
- If they ask for another week, or next week's plan, start the answer with a "## 7 DAYS" section (${week[0]} to ${week[6]}, one line a day, like the first one). Build on the week they have instead of repeating it.
- followUpQuestions are only the big strategy decisions that come next (which buyers, what price, which competitor, what to bet on, what could go wrong). Never about content, scripts, reels, captions or posting, and never small tasks.`;
};

/** The Content tab's own rule: its videos are all Reels. */
const REELS_ONLY = `Every video here is an Instagram Reel. Video ideas and scripts you give are Reels: never suggest YouTube Shorts or TikToks, even when the plan mentions them.`;

const NO_SCRIPTS = `No scripts are written yet. The whole set is written with the "Write my scripts" slider on the Content tab: if they ask for their scripts, tell them to slide it instead of writing the set in this answer.`;

/** The saved scripts in a line each, for a question asked on the Strategy tab. */
function scriptsBrief(strategy: ChatMessage, plan: StrategyPlan): string {
  const scripts = strategy.scripts ?? [];
  if (!scripts.length) return NO_SCRIPTS;
  const labels = scriptDayLabels(scripts, plan);
  return `Their scripts, on the Content tab (the only scripts they have: talk about these by title and hook, and never write a different set in this answer):\n${scripts
    .map((s) => `- "${s.title}" (${SCRIPT_FORMAT}${labels[s.id] ? `, ${labels[s.id]}` : ""}, ${STATUS_LABEL[statusOf(s)].toLowerCase()}). Hook: ${s.hook}`)
    .join("\n")}`;
}

/**
 * A short description of the tab a question comes from and what's on it, so Loopy answers about
 * that: the plan and the days done (Strategy), or the scripts and the plan behind them (Content).
 */
export function sectionContextFor(section: AskSection, strategy: ChatMessage | undefined, label = "strategy"): string {
  const tab = `The founder is on the ${section === "content" ? "Content" : "Strategy"} tab of their analysis page.`;
  if (!strategy) return section === "strategy" ? `${tab}\n${strategyOnly()}` : tab;
  const plan = planOf(strategy);
  const scripts = strategy.scripts ?? [];

  if (section === "content" && scripts.length) {
    return `${tab} ${REELS_ONLY} It shows the ${scripts.length} ready-to-film scripts written for their ${label}. These are their scripts: when they ask to change one, rewrite that one (keep its title so they can find it), and only write new ones when they ask for more:\n${scripts
      .map((s) => `- "${s.title}" (${SCRIPT_FORMAT}, ${s.length.toLowerCase()}${s.day ? `, day ${s.day}` : ""}, ${STATUS_LABEL[statusOf(s)].toLowerCase()}). Hook: ${s.hook} Say: ${cut(s.say.replace(/\n+/g, " "), 280)} Call to action: ${s.cta}`)
      .join("\n")}`;
  }

  const done = new Set(strategy.doneDays ?? []);
  const days = plan.days.map((d, i) => `- ${dayShortLabel(d)}${done.has(i) ? " (done)" : ""}: ${d.title}. ${d.task}`).join("\n");
  const outline = [
    plan.bigIdea ? `Big idea: ${plan.bigIdea.line}` : "",
    plan.northStar ? `North Star: ${plan.northStar.metric}` : "",
    plan.killSignal ? `Kill signal: ${plan.killSignal.signal}` : "",
    days ? `The days:\n${days}` : "",
    plan.stop.length ? `Stop: ${plan.stop.join("; ")}` : "",
    plan.start.length ? `Start: ${plan.start.join("; ")}` : "",
    section === "strategy" ? scriptsBrief(strategy, plan) : "",
  ]
    .filter(Boolean)
    .join("\n");
  return section === "content"
    ? `${tab} It's where they make the content for their ${label}. ${REELS_ONLY} ${NO_SCRIPTS} Anything else about content (ideas, hooks, captions, when to post) you answer here, for this plan:\n${outline}`
    : `${tab} It shows their ${label} as a plan they work through day by day:\n${outline}\n\n${strategyOnly(strategy.startDate)}`;
}
