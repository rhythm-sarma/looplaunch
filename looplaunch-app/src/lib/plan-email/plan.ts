/**
 * The daily plan email: the day-by-day steps of a strategy, and the email for one step.
 * No I/O, so the browser (the analysis menu) and the server share it.
 *
 * Strategies start with a "7 DAYS" section, one line per day (src/lib/ai/prompts.ts):
 *   ## 7 DAYS
 *   **MON:** Audit your product lineup…
 *   **TUE:** …
 */

import { stripMarks } from "@/lib/intelligence/humanize";
import { dateOfDay, dayOffset, firstDayOf, isYmd, longDate, weekCodes } from "@/lib/intelligence/start-date";

export const PLAN_SEND_HOURS = [6, 7, 8, 9, 10, 11];
export const DEFAULT_PLAN_HOUR = 8;
/** Fewer than this and it isn't a day-by-day plan worth a week of emails. */
export const MIN_PLAN_STEPS = 3;
const MAX_STEP_LENGTH = 320;

/** One person's plan email, as the menu and Settings show it. */
export interface PlanEmailStatus {
  sessionId: string;
  company: string;
  totalSteps: number;
  /** How many steps have been sent */
  sentSteps: number;
  sendHour: number;
  timeZone: string;
  status: "active" | "done";
  /** The date of the next step (YYYY-MM-DD), for a plan with dates: nothing goes out before it */
  nextOn?: string;
}

export interface PlanEmailData {
  /** False until the server can send email and the plan_emails table exists */
  available: boolean;
  subscription: PlanEmailStatus | null;
}

/**
 * How to do one day's step: written by Loopy from the whole strategy when the emails start
 * (src/lib/plan-email/guides.ts), so each morning's email says exactly what to do.
 */
export interface DayGuide {
  /** Why today matters for this business */
  goal: string;
  /** 3 to 5 steps, in order */
  tasks: string[];
  /** Something ready to use today: a hook, caption, message, shot list */
  example?: { label: string; text: string };
  /** "About 1 hour" */
  time?: string;
  /** How they know today is done */
  doneWhen?: string;
  tip?: string;
}

const str = (value: unknown, max: number): string => (typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "");

/** A guide as stored or as the model wrote it, checked field by field. Null if there's nothing useful in it. */
export function cleanGuide(raw: unknown): DayGuide | null {
  if (!raw || typeof raw !== "object") return null;
  const g = raw as Record<string, unknown>;
  const goal = str(g.goal, 400);
  const tasks = (Array.isArray(g.tasks) ? g.tasks : []).map((t) => str(t, 400)).filter(Boolean).slice(0, 6);
  if (!goal || tasks.length === 0) return null;
  const ex = g.example && typeof g.example === "object" ? (g.example as Record<string, unknown>) : null;
  // The example keeps its line breaks (a script or a message reads better that way).
  const exampleText = typeof ex?.text === "string" ? ex.text.replace(/\r/g, "").replace(/\n{3,}/g, "\n\n").trim().slice(0, 900) : "";
  const exampleLabel = str(ex?.label, 60);
  return {
    goal,
    tasks,
    example: exampleText && exampleLabel ? { label: exampleLabel, text: exampleText } : undefined,
    time: str(g.time, 40) || undefined,
    doneWhen: str(g.doneWhen, 300) || undefined,
    tip: str(g.tip, 300) || undefined,
  };
}

// ─── Finding the steps ───

/**
 * "**MON:** Post a reel", "- Monday: Post a reel", "**Tue** - Post a reel", "- **Tuesday 29 Dec:** Post
 * a reel" (a later week's answer, content-weeks.ts) → the day and what to do.
 */
const DAY_LINE =
  /^\s*(?:[-*•]\s+|\d+[.)]\s+)?(?:\*\*|__)?\s*(MON(?:DAY)?|TUE(?:S|SDAY)?|WED(?:NESDAY)?|THU(?:RS?|RSDAY)?|FRI(?:DAY)?|SAT(?:URDAY)?|SUN(?:DAY)?)\b\.?(?:\s*,?\s*\(?\s*\d{1,2}(?:st|nd|rd|th)?\s+(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?(?:\s+\d{4})?\s*\)?)?\s*(?:\*\*|__)?\s*[:\-–—]\s*(?:\*\*|__)?\s*(.+)$/i;

const SECTION_HEADING = /^\s*#{1,6}\s*.*\b7[\s-]*DAYS?\b/i;

/**
 * The day lines of a plan, in the order written: the "7 DAYS" section when there is one (it ends at
 * the next heading, once it has started), so a later line that happens to start with "Sun-" can't
 * sneak in.
 */
function dayLines(markdown: string) {
  const lines = markdown.split(/\r?\n/);
  const heading = lines.findIndex((line) => SECTION_HEADING.test(line));
  const found: { line: number; token: string; day: string; step: string }[] = [];
  for (let i = heading >= 0 ? heading + 1 : 0; i < lines.length; i++) {
    if (heading >= 0 && found.length > 0 && /^\s*#{1,6}\s/.test(lines[i])) break;
    const match = DAY_LINE.exec(lines[i]);
    if (match) found.push({ line: i, token: match[1], day: match[1].slice(0, 3).toUpperCase(), step: match[2] });
  }
  return { lines, heading, found };
}

/** Markdown out, so the step reads cleanly in an email subject and body. */
function plainText(markdown: string): string {
  const text = stripMarks(
    markdown
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/`/g, "")
      .replace(/\s+/g, " ")
  );
  return text.length > MAX_STEP_LENGTH ? `${text.slice(0, MAX_STEP_LENGTH - 1).trimEnd()}…` : text;
}

/**
 * The plan's days in the order the week runs, each with its step (each day's first line counts).
 * The week starts on `firstDay`: the start date's weekday for a founder who chose when to start
 * (start-date.ts), else Monday, as every plan was read before.
 */
export function planDayLines(markdown: string, firstDay = "MON"): { day: string; step: string }[] {
  const byDay = new Map<string, string>();
  for (const { day, step: raw } of dayLines(markdown).found) {
    const step = plainText(raw);
    if (step && !byDay.has(day)) byDay.set(day, step);
  }
  return weekCodes(firstDay)
    .filter((day) => byDay.has(day))
    .map((day) => ({ day, step: byDay.get(day)! }));
}

/** The plan's steps in the order the week runs (Monday's first unless it starts on another day), as the daily emails send them. */
export function planSteps(markdown: string, firstDay = "MON"): string[] {
  return planDayLines(markdown, firstDay).map((d) => d.step);
}

const FULL_DAY: Record<string, string> = { MON: "monday", TUE: "tuesday", WED: "wednesday", THU: "thursday", FRI: "friday", SAT: "saturday", SUN: "sunday" };

/** A day written the way another one was: "TUE" for "MON", "Wednesday" for "Tuesday". */
function restyle(token: string, code: string): string {
  const name = token.length > 3 ? FULL_DAY[code] : code.toLowerCase();
  if (token === token.toUpperCase()) return name.toUpperCase();
  if (token === token.toLowerCase()) return name;
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * A strategy written for a week that starts on `firstDay`, with its "7 DAYS" lines in that week's
 * order. Loopy is told the order; if it still writes the days Monday first, its first line is still
 * meant as day 1, so the lines keep their order and their words and only the day names move along
 * ("MON … SUN" becomes "TUE … MON"). Days written in the week's order (even with one left out)
 * are left alone, and so is a plan without a "7 DAYS" heading or with a day written twice.
 */
export function alignWeek(markdown: string, firstDay: string): string {
  const { lines, heading, found } = dayLines(markdown);
  if (heading < 0 || found.length < MIN_PLAN_STEPS || found.length > 7) return markdown;
  const offsets = found.map((d) => dayOffset(d.day, firstDay));
  if (new Set(offsets).size !== offsets.length) return markdown;
  if (offsets.every((o, i) => i === 0 || o > offsets[i - 1])) return markdown;
  const codes = weekCodes(firstDay);
  found.forEach((d, i) => {
    lines[d.line] = lines[d.line].replace(d.token, restyle(d.token, codes[i]));
  });
  return lines.join("\n");
}

/**
 * The plan with one day's line saying something else ("Change Tuesday's script", approved): only the
 * words after that day's "**TUE:**" change, and every other character stays as it was. Unchanged
 * when the plan has no line for that day.
 */
export function replaceDayLine(markdown: string, day: string, task: string): string {
  const { lines, found } = dayLines(markdown);
  const at = found.find((d) => d.day === day);
  if (!at) return markdown;
  const line = lines[at.line];
  // "**TUE: Post a reel**": the closing stars belong to the line, not to what it says
  const close = /(\*\*|__)\s*$/.exec(at.step);
  const keep = close && (at.step.split(close[1]).length - 1) % 2 === 1 ? close[0] : "";
  lines[at.line] = `${line.slice(0, line.length - at.step.length)}${task}${keep}`;
  // Put back the line breaks as they were ("\r\n" stays "\r\n")
  const breaks = markdown.match(/\r?\n/g) ?? [];
  return lines.map((l, i) => l + (breaks[i] ?? "")).join("");
}

/** An answer as latestPlan reads it; a later week's answer points to its strategy (content-weeks.ts). */
export interface PlanMessage {
  id?: string;
  role: string;
  content: string;
  startDate?: string;
  week?: { n: number; strategyId: string };
}

export interface FoundPlan {
  index: number;
  steps: string[];
  /** Each step's day ("TUE"), same order as steps */
  days: string[];
  /** When the plan's strategy has a start date: that date, and which week of it this plan is (1 = its own) */
  startDate?: string;
  week: number;
}

/** The newest answer that has a day-by-day plan, if any, read in the order its week runs. */
export function latestPlan(messages: PlanMessage[]): FoundPlan | null {
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role !== "assistant") continue;
    const chosen = (message.week ? messages.find((m) => m.id === message.week!.strategyId) : message)?.startDate;
    const startDate = isYmd(chosen) ? chosen : undefined;
    const lines = planDayLines(message.content, firstDayOf(startDate));
    if (lines.length >= MIN_PLAN_STEPS) {
      return { index: i, steps: lines.map((d) => d.step), days: lines.map((d) => d.day), startDate, week: message.week?.n ?? 1 };
    }
  }
  return null;
}

/** The real date of each step, when the plan has a start date. */
export function planStepDates(plan: Pick<FoundPlan, "days" | "startDate" | "week">): string[] | undefined {
  const { startDate } = plan;
  if (!startDate) return undefined;
  const dates = plan.days.map((day) => dateOfDay(startDate, day, plan.week));
  return dates.every((d): d is string => Boolean(d)) ? dates : undefined;
}

/**
 * Where someone's emails start, for a plan with dates: today's step goes out at once, steps from
 * days already gone are skipped, and a plan that starts later sends nothing until its first day.
 * A plan without dates, or whose week is over, starts at step 1 at once, as before (its dates dropped).
 */
export function emailStart(dates: string[] | undefined, today: string): { first: number; sendNow: boolean; dates?: string[] } {
  const first = dates ? dates.findIndex((d) => d >= today) : -1;
  if (!dates || first < 0) return { first: 0, sendNow: true };
  return { first, sendNow: dates[first] <= today, dates };
}

/** A step never goes out before its date. */
export const stepDue = (dates: (string | null)[], step: number, today: string) => !dates[step] || dates[step]! <= today;

export function hourLabel(hour: number): string {
  const h = hour % 12 === 0 ? 12 : hour % 12;
  return `${h}:00 ${hour < 12 ? "AM" : "PM"}`;
}

// ─── The email ───

export interface PlanEmailInput {
  company: string;
  steps: string[];
  /** Which step this email is about (0 = day 1) */
  stepIndex: number;
  /** Each step's real date (YYYY-MM-DD), when the founder chose when to start */
  dates?: (string | null)[];
  /** How to do today's step, when Loopy has written it */
  guide?: DayGuide | null;
  /** The analysis, with the whole plan */
  planUrl: string;
  /** Where to change the time or stop */
  manageUrl: string;
}

const shorten = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text);

export function planEmailSubject({ steps, stepIndex }: Pick<PlanEmailInput, "steps" | "stepIndex">): string {
  return `Day ${stepIndex + 1} of ${steps.length}: ${shorten(steps[stepIndex], 70)}`;
}

/** "Tuesday 22 December" for a step of a plan with dates, else nothing. */
const dateOf = (input: Pick<PlanEmailInput, "dates">, index: number) => {
  const date = input.dates?.[index];
  return date ? longDate(date) : "";
};

function closingLine(input: PlanEmailInput): { label: string; text: string } {
  const next = input.steps[input.stepIndex + 1];
  const on = dateOf(input, input.stepIndex + 1);
  return next
    ? { label: on ? `Next, ${on}` : "Tomorrow", text: next }
    : { label: "That's the plan", text: "This was the last step. Open Loop Launch for your next plan when you're ready." };
}

export function planEmailText(input: PlanEmailInput): string {
  const { company, steps, stepIndex, planUrl, manageUrl, guide } = input;
  const closing = closingLine(input);
  const on = dateOf(input, stepIndex);
  const lines = [`Day ${stepIndex + 1} of ${steps.length} of your plan for ${company}${on ? `, ${on}` : ""}.`, "", `Today: ${steps[stepIndex]}`];
  if (guide) {
    lines.push("", guide.goal, "", `Do this today${guide.time ? ` (${guide.time.toLowerCase()})` : ""}:`);
    guide.tasks.forEach((task, i) => lines.push(`${i + 1}. ${task}`));
    if (guide.example) lines.push("", `${guide.example.label}:`, guide.example.text);
    if (guide.doneWhen) lines.push("", `Done when: ${guide.doneWhen}`);
    if (guide.tip) lines.push(`Tip: ${guide.tip}`);
  }
  lines.push("", `${closing.label}: ${closing.text}`, "", `See the whole plan: ${planUrl}`, `Change the time or stop these emails: ${manageUrl}`);
  return lines.join("\n");
}

const escapeHtml = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const LABEL = "margin:0 0 10px;font-size:12px;font-weight:600;letter-spacing:0.04em;text-transform:uppercase;color:#6D28D9";

/** The "Do this today" part: numbered steps, the ready-to-use example, and how to know it's done. */
function guideHtml(guide: DayGuide): string {
  const tasks = guide.tasks
    .map(
      (task, i) => `<tr>
<td valign="top" style="padding:0 12px 12px 0;width:24px"><div style="width:24px;height:24px;border-radius:12px;background:#EDE9FE;color:#5B21B6;font-size:13px;font-weight:700;line-height:24px;text-align:center">${i + 1}</div></td>
<td valign="top" style="padding:2px 0 12px;font-size:15px;line-height:22px;color:#27272A">${escapeHtml(task)}</td>
</tr>`
    )
    .join("");
  const time = guide.time
    ? `<span style="float:right;font-size:12px;font-weight:500;letter-spacing:0;text-transform:none;color:#71717A">${escapeHtml(guide.time)}</span>`
    : "";
  const example = guide.example
    ? `<div style="margin:6px 0 0;padding:16px 18px;border-radius:12px;background:#F5F3FF;border:1px solid #DDD6FE">
<p style="${LABEL};margin-bottom:8px">${escapeHtml(guide.example.label)}</p>
<p style="margin:0;font-size:15px;line-height:23px;color:#18181B;white-space:pre-line">${escapeHtml(guide.example.text)}</p>
</div>`
    : "";
  const doneWhen = guide.doneWhen
    ? `<p style="margin:18px 0 0;font-size:14px;line-height:21px;color:#3F3F46"><strong style="color:#047857">Done when:</strong> ${escapeHtml(guide.doneWhen)}</p>`
    : "";
  const tip = guide.tip
    ? `<p style="margin:8px 0 0;font-size:14px;line-height:21px;color:#3F3F46"><strong style="color:#18181B">Tip:</strong> ${escapeHtml(guide.tip)}</p>`
    : "";
  return `<div style="margin:16px 0 0;padding:18px 20px 8px;border-radius:12px;background:#FFFFFF;border:1px solid #E4E4E7">
<p style="${LABEL}">Do this today${time}</p>
<table role="presentation" cellpadding="0" cellspacing="0" style="width:100%">${tasks}</table>
</div>
${example}
${doneWhen}
${tip}`;
}

/** A plain, light email that reads well in any client. The step text comes from the AI, so it's escaped. */
export function planEmailHtml(input: PlanEmailInput): string {
  const { company, steps, stepIndex, planUrl, manageUrl, guide } = input;
  const closing = closingLine(input);
  // One small bar per day: filled up to today.
  const progress = steps
    .map(
      (_, i) =>
        `<td style="padding:0 3px 0 0"><div style="width:28px;height:4px;border-radius:2px;background:${i <= stepIndex ? "#7C3AED" : "#E4E4E7"}"></div></td>`
    )
    .join("");
  const goal = guide ? `<p style="margin:10px 0 0;font-size:14px;line-height:21px;color:#52525B">${escapeHtml(guide.goal)}</p>` : "";
  const on = dateOf(input, stepIndex);
  const date = on ? `<span style="font-weight:400;color:#71717A"> · ${escapeHtml(on)}</span>` : "";

  return `<!DOCTYPE html><html><body style="margin:0;background:#FAFAFA">
<div style="max-width:560px;margin:0 auto;padding:32px 24px;font-family:${FONT};color:#18181B">
<p style="margin:0 0 6px;font-size:13px;color:#71717A">Loop Launch · Your plan for ${escapeHtml(company)}</p>
<h1 style="margin:0 0 12px;font-size:22px;line-height:28px;font-weight:600">Day ${stepIndex + 1} of ${steps.length}${date}</h1>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px"><tr>${progress}</tr></table>
<div style="padding:18px 20px;border-radius:12px;background:#FFFFFF;border:1px solid #E4E4E7">
<p style="${LABEL};margin-bottom:6px">Today</p>
<p style="margin:0;font-size:17px;line-height:26px;font-weight:600;color:#18181B">${escapeHtml(steps[stepIndex])}</p>
${goal}
</div>
${guide ? guideHtml(guide) : ""}
<p style="margin:22px 0 0;font-size:14px;line-height:21px;color:#52525B"><strong style="color:#3F3F46">${escapeHtml(closing.label)}:</strong> ${escapeHtml(closing.text)}</p>
<p style="margin:24px 0 0"><a href="${escapeHtml(planUrl)}" style="display:inline-block;padding:11px 20px;border-radius:999px;background:#18181B;color:#FFFFFF;font-size:14px;font-weight:600;text-decoration:none">See the whole plan</a></p>
<p style="margin:28px 0 0;font-size:13px;line-height:20px;color:#71717A">You get this because you turned on daily plan emails in Loop Launch. <a href="${escapeHtml(manageUrl)}" style="color:#71717A">Change the time or stop these emails</a>.</p>
</div></body></html>`;
}
