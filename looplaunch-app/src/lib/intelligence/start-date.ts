/**
 * When a founder's 7 days start (asked for on 2026-12-22: "today is Tuesday, but Looplaunch shows
 * me Monday, Tuesday, Wednesday… it will create confusion"). The New analysis page asks "When do
 * you want to start?" and saves the answer as `startDate` (YYYY-MM-DD, the browser's own date) on
 * the analysis's answers. The strategy written for it carries the same date (ChatMessage.startDate),
 * and its week runs from that day: picked Tuesday 22 December, the days are TUE, WED … MON, 22 to
 * 28 December, and the next week 29 December to 4 January.
 *
 * Analyses from before have no start date and stay Monday-first, with no dates shown.
 *
 * Dates here are calendar days, not moments: "2026-12-22" is worked on as a UTC date, so the
 * server's time zone never shifts a day. No I/O, so the page, the routes and the emails share it.
 */

/** The days as the strategy's "7 DAYS" section writes them, Monday first. */
export const WEEK_CODES = ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"] as const;

/** The furthest ahead a founder can start. */
export const MAX_START_DAYS = 60;

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const WEEKDAYS = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;
const pad = (n: number) => String(n).padStart(2, "0");

/** A calendar day as a UTC date, or null when it isn't a real one ("2026-02-30"). */
function toUtc(ymd: string): Date | null {
  const m = YMD.exec(ymd);
  if (!m) return null;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return date.getUTCFullYear() === Number(m[1]) && date.getUTCMonth() === Number(m[2]) - 1 && date.getUTCDate() === Number(m[3]) ? date : null;
}

const fromUtc = (date: Date) => `${date.getUTCFullYear()}-${pad(date.getUTCMonth() + 1)}-${pad(date.getUTCDate())}`;

/** "2026-12-22", a real calendar day. */
export const isYmd = (value: unknown): value is string => typeof value === "string" && toUtc(value) !== null;

/** Today in the browser's own time zone (people are mostly in India, hours ahead of the server's UTC). */
export function localYmd(now = new Date()): string {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** "2026-12-29" plus 7 days is "2027-01-05". */
export function addDays(ymd: string, days: number): string {
  const date = toUtc(ymd);
  if (!date) return ymd;
  date.setUTCDate(date.getUTCDate() + days);
  return fromUtc(date);
}

/** Days from one calendar day to another (negative when `to` comes first). */
export function daysBetween(from: string, to: string): number {
  const a = toUtc(from);
  const b = toUtc(to);
  return a && b ? Math.round((b.getTime() - a.getTime()) / 86_400_000) : 0;
}

/** 0 = Monday … 6 = Sunday */
const weekdayIndex = (date: Date) => (date.getUTCDay() + 6) % 7;

/** "2026-12-22" → "TUE" */
export function weekdayOf(ymd: string): string {
  const date = toUtc(ymd);
  return date ? WEEK_CODES[weekdayIndex(date)] : "MON";
}

/** The day a week starts on: the start date's weekday, or Monday for analyses without one. */
export const firstDayOf = (startDate?: string): string => (isYmd(startDate) ? weekdayOf(startDate) : "MON");

/** The seven days in the order the week runs: from "TUE", TUE WED THU FRI SAT SUN MON. */
export function weekCodes(firstDay = "MON"): string[] {
  const start = Math.max(0, WEEK_CODES.indexOf(firstDay.toUpperCase() as (typeof WEEK_CODES)[number]));
  return WEEK_CODES.map((_, i) => WEEK_CODES[(start + i) % 7]);
}

/** How far into the week a day falls: from "TUE", TUE is 0 and MON is 6. -1 for anything else. */
export function dayOffset(code: string, firstDay = "MON"): number {
  return weekCodes(firstDay).indexOf(code.toUpperCase());
}

/**
 * The real date of a day of the plan: the first `code` on or after the start date, in the given
 * week (1 is the plan's own). Undefined when the analysis has no start date.
 */
export function dateOfDay(startDate: string | undefined, code: string, week = 1): string | undefined {
  if (!isYmd(startDate)) return undefined;
  const offset = dayOffset(code, weekdayOf(startDate));
  return offset < 0 ? undefined : addDays(startDate, offset + 7 * (Math.max(1, week) - 1));
}

/** The first day of a later week: week 2 starts 7 days after the plan's own. */
export const weekStart = (startDate: string, week: number) => addDays(startDate, 7 * (Math.max(1, week) - 1));

/** "22 Dec" */
export function shortDate(ymd: string): string {
  const date = toUtc(ymd);
  return date ? `${date.getUTCDate()} ${MONTHS[date.getUTCMonth()].slice(0, 3)}` : "";
}

/** "Tuesday 22 December" */
export function longDate(ymd: string): string {
  const date = toUtc(ymd);
  return date ? `${WEEKDAYS[weekdayIndex(date)]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}` : "";
}

/** "Tue 22 Dec" */
export function shortDayDate(ymd: string): string {
  const date = toUtc(ymd);
  return date ? `${WEEKDAYS[weekdayIndex(date)].slice(0, 3)} ${shortDate(ymd)}` : "";
}

/** "Tuesday 22 December 2026", for prompts, where the year leaves no doubt. */
export function fullDate(ymd: string): string {
  const date = toUtc(ymd);
  return date ? `${longDate(ymd)} ${date.getUTCFullYear()}` : "";
}

/** "Tuesday 29 December to Monday 4 January": the seven days of a week of the plan. */
export function weekSpan(startDate: string, week = 1): string {
  const first = weekStart(startDate, week);
  return `${longDate(first)} to ${longDate(addDays(first, 6))}`;
}

/**
 * The date the page sends for the founder's answer to "When do you want to start?": "today" is
 * their own today, and a picked day that has passed meanwhile (the answer left open overnight)
 * becomes today too. Undefined when there's no answer.
 */
export function chosenStart(choice: string, today: string): string | undefined {
  if (choice === "today") return today;
  if (!isYmd(choice)) return undefined;
  return choice < today ? today : choice;
}

/** The answer as the review list and the brief show it: "Today, Tuesday 22 December" or "Friday 1 January". */
export function startAnswerText(choice: string, today: string): string {
  const date = chosenStart(choice, today);
  if (!date) return "";
  return date === today ? `Today, ${longDate(date)}` : longDate(date);
}

/**
 * A start date sent by the page, or undefined when it isn't one. The page sends the founder's own
 * date, which can be a day ahead of the server's (India) or behind it (the Americas), so a day of
 * slack on each side.
 */
export function cleanStartDate(value: unknown, now = new Date()): string | undefined {
  if (!isYmd(value)) return undefined;
  const today = now.toISOString().slice(0, 10);
  const ahead = daysBetween(today, value);
  return ahead >= -1 && ahead <= MAX_START_DAYS + 1 ? value : undefined;
}

/**
 * For the strategy prompt: which date day 1 is and the order to write the days in. Empty for an
 * analysis without a start date, so its prompt stays word for word what it was.
 */
export function weekOrderNote(startDate: string | undefined): string {
  if (!isYmd(startDate)) return "";
  return `Day 1 is ${fullDate(startDate)}, the day the founder chose to start, so the 7 DAYS run ${weekSpan(startDate)}: write them in this order, ${weekCodes(weekdayOf(startDate)).join(", ")}.`;
}
