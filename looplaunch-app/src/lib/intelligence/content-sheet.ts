/**
 * The plan as a spreadsheet (asked for on 2026-12-19). The first sheet is what to do: a row for
 * every day, with its icon, its steps and the video that goes with it. The second has every script
 * in full. Both stack the weeks, week 1 at the top and each new one below the last. Status is a
 * drop-down with the app's words and colours, so the team can carry on in Excel or Google Sheets.
 */

import { buildWorkbook, type Choice, type Row, type Sheet, type Tint, type WorkbookLook } from "@/lib/xlsx";
import type { ContentWeek } from "./content-weeks";
import { DAY_ICON_PNG } from "./day-icons";
import { DAY_KIND_LABEL, dayKind, type DayKind } from "./day-kind";
import { SCRIPT_FORMAT, SCRIPT_STATUSES, STATUS_LABEL, dayLabel, statusOf } from "./plan";
import { shortDate } from "./start-date";
import type { ScriptCaption, ScriptStatus, VideoScript } from "./types";

// The app's light-mode colours (globals.css)
const LOOK: WorkbookLook = {
  headerFill: "66399F",
  headerText: "FFFFFF",
  ink: "17171B",
  line: "DCDCE3",
  tints: [
    { label: "", fill: "F2EAFC", text: "66399F" },
    { label: "", fill: "E5EFFA", text: "1F5C99" },
  ],
};
const STATUS_COLOUR: Record<ScriptStatus, Omit<Choice, "label">> = {
  todo: { fill: "FBE8E5", text: "A82A22" },
  editing: { fill: "F2EAFC", text: "66399F" },
  ready: { fill: "E2F3E8", text: "1C673E" },
  posted: { fill: "ECECF1", text: "55555E" },
};
const STATUSES: Choice[] = SCRIPT_STATUSES.map((s) => ({ label: STATUS_LABEL[s], ...STATUS_COLOUR[s] }));
const DONE: Choice[] = [
  { label: "Done", ...STATUS_COLOUR.ready },
  { label: "To do", ...STATUS_COLOUR.posted },
];

const captionText = (c: ScriptCaption) => [c.firstLine, c.body, c.ask].filter(Boolean).join("\n\n");
/** "1. Wide shot of the store" on a line each, whether or not the script numbered them */
const numbered = (text: string) => {
  const list = text.split("\n").map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim()).filter(Boolean);
  return list.length > 1 ? list.map((line, i) => `${i + 1}. ${line}`).join("\n") : (list[0] ?? "");
};
const tintOf = (week: ContentWeek) => ((week.n - 1) % 2) as Tint;
const iconKey = (kind: DayKind, tint: Tint) => `${kind}-${tint}`;
const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;
/** "Week 2" or, for a plan with dates, "Week 2, 29 Dec to 4 Jan" */
const weekName = (w: ContentWeek) => {
  const days = w.days.length ? w.days : w.scriptDays;
  const first = days[0]?.date;
  const last = days.at(-1)?.date;
  return first && last ? `Week ${w.n}, ${shortDate(first)} to ${shortDate(last)}` : `Week ${w.n}`;
};
const band = (w: ContentWeek): Row => ({
  band: `${weekName(w)}:  ${[w.days.length ? count(w.days.length, "day") : "", w.scripts.length ? count(w.scripts.length, "video") : ""].filter(Boolean).join(", ")}`,
  tint: tintOf(w),
});

/** The videos that go with a day, each as "Reel: title" and how it opens. */
const videos = (scripts: VideoScript[]) => scripts.map((s) => `${SCRIPT_FORMAT}: ${s.title}\nHook: ${s.hook}`).join("\n\n");

/** A week's days, one row each, then its videos that have no day. */
function dayRows(w: ContentWeek): Row[] {
  const tint = tintOf(w);
  const days = w.days.length
    ? w.days.map((d, i): Row => ({
        tint,
        icon: iconKey(dayKind(d), tint),
        cells: ["", dayLabel(d), w.doneDays.includes(i) ? "Done" : "To do", d.title, d.task, numbered(d.steps.join("\n")), videos(w.scripts.filter((s) => s.day === i + 1)), d.why, d.minutes],
      }))
    : // Scripts without a plan of their own: the days they go out on
      w.scriptDays.flatMap((d, i): Row[] => {
        const own = w.scripts.filter((s) => s.day === i + 1);
        return own.length ? [{ tint, icon: iconKey("post", tint), cells: ["", dayLabel(d), "To do", "Post this day's video", "", "", videos(own)] }] : [];
      });
  const loose = w.scripts.filter((s) => !s.day || s.day > w.scriptDays.length);
  return loose.length ? [...days, { tint, icon: iconKey("film", tint), cells: ["", "Any day", "To do", count(loose.length, "more video"), "Film and post when a day has room.", "", videos(loose)] }] : days;
}

/** The sheets, before they're a file: what to do each day, then the scripts (when there are any). */
export function contentSheets(weeks: ContentWeek[]): Sheet[] {
  const sheets: Sheet[] = [
    {
      name: "Weekly plan",
      columns: [
        { header: "", width: 6, tinted: true },
        { header: "Day", width: 16, tinted: true },
        { header: "Status", width: 11, choices: DONE },
        { header: "Task", width: 28, bold: true },
        { header: "What to do", width: 50 },
        { header: "Steps", width: 58 },
        { header: "Video", width: 44 },
        { header: "Why it matters", width: 40 },
        { header: "Minutes", width: 10 },
      ],
      rows: weeks.flatMap((w) => [band(w), ...dayRows(w)]),
    },
  ];
  const filmed = weeks.filter((w) => w.scripts.length);
  if (filmed.length) {
    sheets.push({
      name: "Scripts",
      columns: [
        { header: "Post on", width: 16, tinted: true },
        { header: "Status", width: 15, choices: STATUSES },
        { header: "Title", width: 30, bold: true },
        { header: "Format", width: 10 },
        { header: "Length", width: 14 },
        { header: "Hook (first 3 seconds)", width: 36 },
        { header: "Opening shot", width: 36 },
        { header: "What to say", width: 60 },
        { header: "What to film", width: 44 },
        { header: "On-screen text", width: 26 },
        { header: "Call to action", width: 34 },
        { header: "Caption", width: 56 },
        { header: "Hashtags", width: 26 },
      ],
      rows: filmed.flatMap((w) => [
        { band: `${weekName(w)}:  ${count(w.scripts.length, "video")}`, tint: tintOf(w) },
        ...[...w.scripts]
          .sort((a, b) => (a.day ?? 99) - (b.day ?? 99))
          .map((s) => ({
            tint: tintOf(w),
            cells: [
              s.day && w.scriptDays[s.day - 1] ? dayLabel(w.scriptDays[s.day - 1]) : "Any day",
              STATUS_LABEL[statusOf(s)],
              s.title,
              SCRIPT_FORMAT,
              s.length,
              s.hook,
              s.openingShot,
              s.say,
              numbered(s.film),
              s.onScreenText,
              s.cta,
              s.caption ? captionText(s.caption) : "",
              s.caption?.hashtags.join(" ") ?? "",
            ],
          })),
      ]),
    });
  }
  return sheets;
}

/** The days' icons are drawn in these, one for each kind of week (scripts/make-sheet-icons.mjs) */
export const ICON_COLOURS = LOOK.tints.map((tint) => `#${tint.text}`);

const pictures = () =>
  Object.fromEntries(
    Object.entries(DAY_ICON_PNG).flatMap(([kind, both]) =>
      both.map((base64, tint) => [iconKey(kind as DayKind, tint as Tint), { png: Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)), alt: DAY_KIND_LABEL[kind as DayKind] }])
    )
  );

export const XLSX_TYPE = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** The .xlsx file: the Excel download, and what Google turns into a Google Sheet (lib/google-sheets.ts). */
export function buildContentWorkbook(weeks: ContentWeek[], companyName: string, created = new Date()): Promise<Uint8Array> {
  return buildWorkbook(contentSheets(weeks), LOOK, { title: `${companyName} weekly plan`, created }, pictures());
}
