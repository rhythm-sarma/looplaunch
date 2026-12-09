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
import { stripDashes } from "./humanize";
import { cleanCaption } from "./instagram";
import type { MindMapBranch, MindMapData, MindMapLeaf } from "./mind-map";
import type { AnalysisSection, ChatMessage, PlanDay, StrategyPlan, VideoScript } from "./types";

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
    if (message.role === "assistant" && message.id !== skipId && planDayLines(message.content).length >= MIN_PLAN_STEPS) {
      return [{ index, message, label: "strategy" }];
    }
  }
  return [];
}

/** Follow-ups asked before the tabs existed belong to Strategy. */
export const sectionOf = (message: ChatMessage): AnalysisSection => message.section ?? "strategy";

export interface ThreadTurn {
  /** Undefined for an answer saved without its question */
  question?: ChatMessage;
  /** Undefined while it's being written, or if it failed */
  answer?: ChatMessage;
  /** Position of the turn's last message in the conversation */
  index: number;
  section: AnalysisSection;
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
export function sectionThread(messages: ChatMessage[], section: AnalysisSection): ThreadTurn[] {
  return conversationTurns(messages).turns.filter((turn) => turn.section === section);
}

/**
 * What Loopy sees as the conversation when a question comes from one tab: the strategies (with
 * the prompts that asked for them) and that tab's own questions and answers, in order. Questions
 * from the other tabs stay out, so each tab's answers build on its own thread.
 */
export function historyFor(messages: ChatMessage[], section: AnalysisSection): ChatMessage[] {
  const { turns } = conversationTurns(messages);
  const elsewhere = new Set<string>();
  for (const turn of turns) {
    if (turn.section === section) continue;
    if (turn.question) elsewhere.add(turn.question.id);
    if (turn.answer) elsewhere.add(turn.answer.id);
  }
  return messages.filter((m) => !elsewhere.has(m.id));
}

// ─── Plans ───

const DAY_NAMES: Record<string, string> = { MON: "Monday", TUE: "Tuesday", WED: "Wednesday", THU: "Thursday", FRI: "Friday", SAT: "Saturday", SUN: "Sunday" };

/** "MON" → "Monday" */
export const dayName = (day: string) => DAY_NAMES[day] ?? day;
/** "MON" → "Mon" */
export const dayShort = (day: string) => (DAY_NAMES[day] ?? day).slice(0, 3);

const oneLine = (value: unknown, max: number): string =>
  typeof value === "string" ? stripDashes(value.replace(/\s+/g, " ").trim()).slice(0, max).trim() : "";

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

/** The strategy's days as the plan starts them: each day's line, word for word. */
export function planDaysFrom(markdown: string): PlanDay[] {
  return planDayLines(stripDashes(markdown)).map(({ day, step }) => ({ day, task: step, title: shortTitle(step), steps: [] }));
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

const plain = (text: string) =>
  text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\*\*|__|`/g, "")
    .replace(/^\s*(?:[-*•]|\d+[.)])\s+/, "")
    .replace(/^#+\s*/, "")
    .replace(/\s+/g, " ")
    .trim();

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

/** The opening paragraph, when a strategy has one before its first heading. */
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
  const line = sentence ? sentence[1] : text1.slice(0, 160);
  const detail = text1.slice(line.length).trim();
  return { line, detail: detail ? detail.slice(0, 400) : undefined };
}

/** What the tabs can show from the strategy's text alone: before Loopy's plan arrives, or if it can't be written. */
export function planFromMarkdown(markdown: string): StrategyPlan {
  const text = stripDashes(markdown);
  return {
    bigIdea: opening(text),
    ...tracking(text),
    days: planDaysFrom(text),
    ...stopStart(text),
    sections: headedSections(text),
    source: "parsed",
  };
}

/** The plan to show for a strategy answer: Loopy's when written, else read from the text. */
export const planOf = (message: ChatMessage): StrategyPlan => message.plan ?? planFromMarkdown(message.content);

/** The first day not yet ticked off (0 = Monday), or -1 when every day is done. */
export function nextDayIndex(plan: StrategyPlan, done: number[] | undefined): number {
  const ticked = new Set(done ?? []);
  return plan.days.findIndex((_, i) => !ticked.has(i));
}

// ─── Scripts ───

function format(value: unknown): string {
  const f = oneLine(value, 20).toLowerCase();
  if (/short/.test(f)) return "Short";
  if (/tik ?tok/.test(f)) return "TikTok";
  if (/story/.test(f)) return "Story";
  return "Reel";
}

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
      format: format(s.format),
      length: oneLine(s.length, 30) || "About 30 seconds",
      title,
      hook,
      openingShot: oneLine(s.openingShot, 300),
      say,
      film: multiLine(s.film, 700),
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
    `${s.title} (${s.format}, ${s.length.toLowerCase()})`,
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
 * The day on each script's card: "Tuesday", or "Tuesday, video 1 of 2" when the plan puts more
 * than one video on a day, so two cards that both say Tuesday read as a pair, not a mistake.
 */
export function scriptDayLabels(scripts: VideoScript[], plan: StrategyPlan): Record<string, string> {
  const byDay = new Map<number, string[]>();
  for (const s of scripts) if (s.day) byDay.set(s.day, [...(byDay.get(s.day) ?? []), s.id]);
  const labels: Record<string, string> = {};
  for (const [day, ids] of byDay) {
    const name = plan.days[day - 1] ? dayName(plan.days[day - 1].day) : `Day ${day}`;
    ids.forEach((id, i) => {
      labels[id] = ids.length > 1 ? `${name}, video ${i + 1} of ${ids.length}` : name;
    });
  }
  return labels;
}

// ─── Mind map ───

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, "")}…`);

function point(text: string, link?: MindMapLeaf["link"]): MindMapLeaf {
  const label = cut(text, 64);
  return { label, detail: label === text ? undefined : text, link };
}

/**
 * The plan as a mind map: the days, what to stop and start, the strategy's sections, the
 * scripts and what to track. Each point links to its place in the other tabs.
 */
export function mindMapFromPlan(plan: StrategyPlan, scripts: VideoScript[] | undefined, root: string): MindMapData {
  const branches: MindMapBranch[] = [];
  if (plan.days.length) {
    branches.push({
      label: `Your ${plan.days.length} days`,
      leaves: plan.days.map((d, i) => ({
        label: cut(`${dayShort(d.day)}: ${d.title}`, 64),
        detail: [d.task, d.why].filter(Boolean).join(" "),
        link: { tab: "strategy", day: i },
      })),
    });
  }
  if (plan.stop.length) branches.push({ label: "Stop", leaves: plan.stop.map((s) => point(s)) });
  if (plan.start.length) branches.push({ label: "Start", leaves: plan.start.map((s) => point(s)) });
  if (plan.sections.length) {
    branches.push({
      label: "The strategy",
      leaves: plan.sections.map((s, i) => ({ label: cut(s.title, 64), detail: cut(plain(s.body.replace(/\n+/g, " ")), 600), link: { tab: "strategy", section: i } })),
    });
  }
  if (scripts?.length) {
    branches.push({
      label: "Scripts",
      leaves: scripts.map((s) => ({ label: cut(s.title, 64), detail: [s.hook, s.openingShot].filter(Boolean).join(" "), link: { tab: "content", script: s.id } })),
    });
  }
  const track: MindMapLeaf[] = [];
  if (plan.northStar) track.push({ label: cut(`North Star: ${plan.northStar.metric}`, 64), detail: [plan.northStar.metric, plan.northStar.how].filter(Boolean).join(". ") });
  if (plan.killSignal) track.push({ label: cut(`Kill signal: ${plan.killSignal.signal}`, 64), detail: [plan.killSignal.signal, plan.killSignal.action].filter(Boolean).join(". ") });
  if (track.length) branches.push({ label: "What to track", leaves: track });

  return {
    root: cut(root, 40),
    summary: plan.bigIdea ? [plan.bigIdea.line, plan.bigIdea.detail].filter(Boolean).join(" ") : undefined,
    branches: branches.slice(0, 8).map((b) => ({ ...b, leaves: b.leaves.slice(0, 8) })),
  };
}

// ─── What a question's tab shows, for Loopy ───

const TAB_NAMES: Record<AnalysisSection, string> = { strategy: "Strategy", content: "Content", mindmap: "Mind map", research: "Research" };

/**
 * A short description of the tab a question comes from and what's on it, so Loopy answers about
 * that: the plan and the days done (Strategy, Mind map), the scripts (Content), the search research.
 */
export function sectionContextFor(section: AnalysisSection, strategy: ChatMessage | undefined, label = "strategy"): string {
  const tab = `The founder is on the ${TAB_NAMES[section]} tab of their analysis page.`;
  if (section === "research") {
    return `${tab} It shows the search research: what their buyers ask Google, the ads running in their market, and the competitors found. Ground the answer in that research.`;
  }
  if (!strategy) return tab;
  const plan = planOf(strategy);
  const done = new Set(strategy.doneDays ?? []);
  const days = plan.days.map((d, i) => `- ${dayShort(d.day)}${done.has(i) ? " (done)" : ""}: ${d.title}. ${d.task}`).join("\n");

  if (section === "content") {
    const scripts = strategy.scripts ?? [];
    if (!scripts.length) return `${tab} No scripts have been written for their ${label} yet.`;
    return `${tab} It shows the ${scripts.length} ready-to-film scripts written for their ${label}:\n${scripts
      .map((s) => `- "${s.title}" (${s.format}, ${s.length.toLowerCase()}${s.day ? `, day ${s.day}` : ""}). Hook: ${s.hook} Say: ${cut(s.say.replace(/\n+/g, " "), 280)} Call to action: ${s.cta}`)
      .join("\n")}`;
  }

  const outline = [
    plan.bigIdea ? `Big idea: ${plan.bigIdea.line}` : "",
    plan.northStar ? `North Star: ${plan.northStar.metric}` : "",
    plan.killSignal ? `Kill signal: ${plan.killSignal.signal}` : "",
    days ? `The days:\n${days}` : "",
    plan.stop.length ? `Stop: ${plan.stop.join("; ")}` : "",
    plan.start.length ? `Start: ${plan.start.join("; ")}` : "",
  ]
    .filter(Boolean)
    .join("\n");
  const what = section === "mindmap" ? `It shows their ${label} as a mind map` : `It shows their ${label} as a plan they work through day by day`;
  return `${tab} ${what}:\n${outline}`;
}
