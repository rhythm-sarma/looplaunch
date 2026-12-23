import assert from "node:assert/strict";
import { describe, test } from "node:test";
import JSZip from "jszip";
import { columnName, type Cell, type Sheet } from "@/lib/xlsx";
import { readAnswerScripts } from "../answer-scripts";
import { buildContentWorkbook, contentSheets } from "../content-sheet";
import { contentWeeks, isNextWeekRequest, weekAnswer, weekPlanAnswer, weekToWrite } from "../content-weeks";
import { cleanWeekDays, planDaysFrom, sevenDayPrompt, strategyAnswers } from "../plan";
import type { ChatMessage, VideoScript } from "../types";

const STRATEGY = "## 7 DAYS\n\n**MON:** Audit your headline.\n**TUE:** Film the Reel.\n**WED:** Post the poll.\n**THU:** Post the Reel.\n**FRI:** Reply to DMs.\n**SAT:** Film the next one.\n**SUN:** Review the numbers.";
const script = (over: Partial<VideoScript> = {}): VideoScript => ({
  id: "s1",
  length: "About 25 seconds",
  title: "Stop typing data into your CRM",
  hook: '"Still typing?"',
  openingShot: "A hand typing.",
  say: "First line.\nSecond line.",
  film: "1. Wide shot\n2. Close up",
  onScreenText: "Stop typing",
  cta: "DM us START",
  day: 4,
  caption: { firstLine: "Still typing?", body: "Here's the fix.", ask: "Save this.", hashtags: ["#crm", "#ai"], searchTerms: [] },
  ...over,
});
let n = 0;
const msg = (role: "user" | "assistant", content: string, over: Partial<ChatMessage> = {}): ChatMessage => ({ id: `m${++n}`, role, content, timestamp: "2026-12-19T10:00:00Z", ...over });

describe("asking for another week", () => {
  test("requests", () => {
    for (const t of [
      "Give me another week",
      "give me content for next week",
      "write scripts for week 2",
      "Can you plan the next 7 days of content?",
      "next week's scripts please",
      "week 2",
      "I need one more week of reels",
      "What should I post next week?",
      "ok, now create the second week",
      "agle hafte ka content banao",
      "Loopy, generate 2 more weeks",
      "give me next week plan",
      "Okay, now give me the plan for next week",
      "What's the plan for next week?",
      "What should I do next week?",
    ])
      assert.equal(isNextWeekRequest(t), true, t);
  });
  test("questions about it, and changes to what's there, aren't", () => {
    for (const t of [
      "When should I post next week?",
      "How often should I post next week?",
      "What should I do next week if sales drop?",
      "Can I film these next week?",
      "Is my plan ready for next week?",
      "I need to cancel next week's shoot",
      "Move the Friday Reel to next week",
      "Rewrite the scripts for week 2",
      "Which script should I film first?",
      "Write captions and hashtags for these videos",
      "Give me 5 Reel ideas for this plan",
      "Give me 3 specific moves for this week.",
    ])
      assert.equal(isNextWeekRequest(t), false, t);
  });
});

describe("the weeks of an analysis", () => {
  const strategy = msg("assistant", STRATEGY, { scripts: [script(), script({ id: "s2", title: "Any day one", day: undefined, status: "posted" })], doneDays: [0] });
  const base = [msg("user", sevenDayPrompt("Kuaster")), strategy];
  const DAYS = cleanWeekDays({ days: ["Call ten leads", "Film the proof", "Reply to DMs", "Post the Reel", "Visit a store", "Film a demo", "Review the numbers"].map((title) => ({ title, task: `${title} today.`, minutes: 32, steps: ["Open the list", "Start"], why: "It sells." })) });
  const plan2 = msg("assistant", weekPlanAnswer(DAYS, 2, 1), { section: "strategy", week: { n: 2, strategyId: strategy.id, days: DAYS } });
  const week2 = msg("assistant", "…", { section: "content", scripts: [script({ title: "Week two video", day: 1 })], week: { n: 2, strategyId: strategy.id } });
  const ask = (section: "strategy" | "content") => msg("user", "give me next week plan", { section });
  const twoWeeks = [...base, ask("content"), week2, ask("strategy"), plan2];
  const shape = (messages: ChatMessage[]) => contentWeeks(messages, strategy).map((w) => [w.n, w.scripts.length, w.days.length]);

  test("the plan's own week comes first, then each week asked for, its plan and scripts together", () => {
    assert.deepEqual(shape(base), [[1, 2, 7]]);
    assert.deepEqual(shape(twoWeeks), [[1, 2, 7], [2, 1, 7]]);
    assert.deepEqual(contentWeeks(twoWeeks, strategy)[1].from, [week2.id, plan2.id]);
    const three = [...twoWeeks, ask("strategy"), { ...plan2, id: "p3", week: { n: 3, strategyId: strategy.id, days: DAYS } }];
    assert.deepEqual(shape(three), [[1, 2, 7], [2, 1, 7], [3, 0, 7]]);
    // Strategy goes on to a new week; Content first writes the scripts a planned week is missing
    assert.equal(weekToWrite(contentWeeks(three, strategy), "strategy"), 4);
    assert.equal(weekToWrite(contentWeeks(three, strategy), "content"), 3);
    assert.equal(weekToWrite(contentWeeks(base, strategy), "content"), 2);
  });
  test("a week of another strategy stays out", () => {
    const other = { ...week2, week: { n: 2, strategyId: "someone-else" } };
    assert.equal(contentWeeks([...base, ask("content"), other], strategy).length, 1);
  });
  test("a next week planned in the chat before weeks were written whole counts, and its scripts join it", () => {
    const old = [msg("user", "Plan my next week", { section: "strategy" }), msg("assistant", STRATEGY.replace("Audit your headline", "Call ten leads"), { section: "strategy" })];
    assert.deepEqual(shape([...base, ...old]), [[1, 2, 7], [2, 0, 7]]);
    assert.equal(weekToWrite(contentWeeks([...base, ...old], strategy), "content"), 2);
    assert.deepEqual(shape([...base, ...old, ask("content"), week2]), [[1, 2, 7], [2, 1, 7]]);
    // ...and the next whole week comes after it
    assert.deepEqual(shape([...base, ...old, ask("strategy"), { ...plan2, week: { n: 3, strategyId: strategy.id, days: DAYS } }]), [[1, 2, 7], [2, 0, 7], [3, 0, 7]]);
  });
  test("a later week never becomes the strategy", () => {
    const own = [msg("user", "plan my week"), msg("assistant", STRATEGY)];
    const later = { ...plan2, week: { n: 2, strategyId: own[1].id, days: DAYS } };
    assert.equal(strategyAnswers([...own, ask("strategy"), later]).at(-1)?.message.id, own[1].id);
  });
  test("a week's days are checked", () => {
    assert.deepEqual([DAYS.length, DAYS[0].day, DAYS[6].day, DAYS[0].minutes], [7, "MON", "SUN", 30]);
    assert.deepEqual(cleanWeekDays({ days: [{ title: "One", task: "Only one day." }] }), []);
    assert.deepEqual(cleanWeekDays({ days: DAYS.map((d, i) => (i === 3 ? { title: "No task" } : d)) }), []);
    assert.deepEqual(cleanWeekDays({ scripts: [] }), []);
    // The answer on the Strategy tab reads back as the same days
    assert.deepEqual(planDaysFrom(weekPlanAnswer(DAYS, 2, 4)).map((d) => d.task), DAYS.map((d) => d.task));
  });

  test("the answer reads back as scripts, every part in place", () => {
    const found = readAnswerScripts(weekAnswer([script(), script({ title: "Second", caption: undefined, cta: "" })], 2, planDaysFrom(STRATEGY)));
    assert.equal(found?.scripts.length, 2);
    assert.equal(found?.scripts[0].title, "Stop typing data into your CRM");
    assert.deepEqual(found?.scripts[0].parts.map((p) => p.label), ["When to post", "Hook (0-3s)", "What to say", "What to film", "On-screen text", "Call to action", "Caption"]);
    assert.match(found!.scripts[0].parts[0].text, /^Thursday\./);
    assert.deepEqual(found?.scripts[0].parts[3].items, ["Wide shot", "Close up"]);
  });

  /** The rows as text: a band by its title, a day or script by the columns asked for */
  const read = (sheet: Sheet, ...columns: number[]): (Cell | Cell[])[] => sheet.rows.map((row) => ("band" in row ? row.band : columns.map((c) => row.cells[c])));

  test("what to do each day, week 2 below week 1", () => {
    const [plan, scripts] = contentSheets(contentWeeks(twoWeeks, strategy));
    assert.deepEqual([plan.name, scripts.name], ["Weekly plan", "Scripts"]);
    assert.deepEqual(read(plan, 1, 2, 3), [
      "Week 1:  7 days, 2 videos",
      ["Monday", "Done", "Audit your headline"],
      ["Tuesday", "To do", "Film the Reel"],
      ["Wednesday", "To do", "Post the poll"],
      ["Thursday", "To do", "Post the Reel"],
      ["Friday", "To do", "Reply to DMs"],
      ["Saturday", "To do", "Film the next one"],
      ["Sunday", "To do", "Review the numbers"],
      ["Any day", "To do", "1 more video"],
      "Week 2:  7 days, 1 video",
      ...DAYS.map((d, i) => [["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"][i], "To do", d.title]),
    ]);
    assert.deepEqual(plan.rows.map((r) => ("band" in r ? "-" : r.icon)).slice(0, 9), ["-", "write-0", "film-0", "message-0", "post-0", "message-0", "film-0", "review-0", "film-0"]);
    assert.equal((plan.rows.at(-1) as { icon?: string }).icon, "review-1");
    assert.match(String(read(plan, 6)[4]), /^Reel: Stop typing data into your CRM\nHook: "Still typing\?"$/);
    assert.deepEqual(read(scripts, 0, 1, 2), ["Week 1:  2 videos", ["Thursday", "To film", "Stop typing data into your CRM"], ["Any day", "Posted", "Any day one"], "Week 2:  1 video", ["Monday", "To film", "Week two video"]]);
    for (const sheet of [plan, scripts]) for (const row of sheet.rows) if (!("band" in row)) assert.ok(row.cells.length <= sheet.columns.length);
  });
  test("scripts without a plan of their own still say which day", () => {
    const [plan] = contentSheets(contentWeeks([...base, ask("content"), week2], strategy));
    assert.deepEqual(read(plan, 1, 3).slice(-2), ["Week 2:  1 video", ["Monday", "Post this day's video"]]);
  });

  test("the file is a valid workbook, and text stays text", async () => {
    const risky = { ...strategy, scripts: [script({ title: "=HYPERLINK(\"x\")", say: "Tom & Jerry <b>\u0007 😀 \uD800 end" })] };
    const zip = await JSZip.loadAsync(await buildContentWorkbook(contentWeeks([base[0], risky], risky), "R&D <Co>"));
    const strings = await zip.file("xl/sharedStrings.xml")!.async("string");
    assert.match(strings, /=HYPERLINK\(&quot;x&quot;\)/);
    assert.match(strings, /Tom &amp; Jerry &lt;b&gt; 😀 {2}end/);
    const sheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    assert.doesNotMatch(sheet, /<f>/);
    assert.match(sheet, /<dataValidation type="list"[^>]*sqref="C3:C9"><formula1>"Done,To do"/);
    assert.match(await zip.file("xl/worksheets/sheet2.xml")!.async("string"), /sqref="B3:B3"><formula1>"To film,Editing,Ready to post,Posted"/);
    assert.match(await zip.file("docProps/core.xml")!.async("string"), /R&amp;D &lt;Co&gt; weekly plan/);
  });
  test("every day has its icon, and the drop-downs skip the week titles", async () => {
    const zip = await JSZip.loadAsync(await buildContentWorkbook(contentWeeks(twoWeeks, strategy), "Kuaster"));
    const sheet = await zip.file("xl/worksheets/sheet1.xml")!.async("string");
    // Week 1 is rows 2 to 10, an empty row, then week 2
    assert.match(sheet, /<mergeCells count="2"><mergeCell ref="A2:I2"\/><mergeCell ref="A12:I12"\/>/);
    assert.match(sheet, /sqref="C3:C10 C13:C19"><formula1>/);
    assert.match(sheet, /<drawing r:id="rId1"\/><\/worksheet>$/);
    const rows = [...(await zip.file("xl/drawings/drawing1.xml")!.async("string")).matchAll(/<xdr:row>(\d+)<\/xdr:row>/g)].map((m) => Number(m[1]) + 1);
    assert.deepEqual(rows, [3, 4, 5, 6, 7, 8, 9, 10, 13, 14, 15, 16, 17, 18, 19]);
    assert.equal(zip.file("xl/drawings/drawing2.xml"), null);
    const pictures = await Promise.all(zip.file(/xl\/media\/image\d+\.png$/).map((f) => f.async("uint8array")));
    assert.equal(new Set(pictures.map((png) => Buffer.from(png).toString("base64"))).size, 12);
    for (const png of pictures) assert.equal(Buffer.from(png.slice(0, 8)).toString("hex"), "89504e470d0a1a0a");
  });
  test("columns past Z", () => assert.deepEqual([0, 25, 26, 51, 52].map(columnName), ["A", "Z", "AA", "AZ", "BA"]));
});
