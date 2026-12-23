import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { buildConversationalAdvisorPrompt } from "@/lib/ai/prompts";
import { profile } from "@/lib/research/__tests__/helpers";
import { alignWeek, emailStart, latestPlan, planEmailHtml, planEmailText, planStepDates, planSteps, stepDue } from "@/lib/plan-email/plan";
import { contentSheets } from "../content-sheet";
import { contentWeeks, weekPlanAnswer } from "../content-weeks";
import {
  cleanWeekDays,
  dayLabel,
  dayShortLabel,
  mindMapFromPlan,
  nextDayIndex,
  planDaysFrom,
  planOf,
  scriptDayLabels,
  sectionContextFor,
  todayIndex,
  withDates,
} from "../plan";
import {
  addDays,
  chosenStart,
  cleanStartDate,
  dateOfDay,
  firstDayOf,
  isYmd,
  localYmd,
  shortDayDate,
  startAnswerText,
  weekCodes,
  weekdayOf,
  weekOrderNote,
  weekSpan,
} from "../start-date";
import type { ChatMessage, OnboardingInput, VideoScript } from "../types";

/** A strategy written the way Loopy is told to for a Tuesday start */
const TUESDAY_STRATEGY = `Your week starts today.

## 7 DAYS

**TUE:** Rewrite your Instagram bio around one promise.
**WED:** Film a Reel showing the product in use.
**THU:** Post the Reel and reply to every comment.
**FRI:** Message ten past buyers on WhatsApp.
**SAT:** Go live for 15 minutes with a Q&A.
**SUN:** Post a carousel of customer reviews.
**MON:** Check the numbers and plan the next week.

## Positioning

Be the one that ships the same day.`;

/** The same week written Monday first, as every plan was before 2026-12-22 */
const MONDAY_STRATEGY = `## 7 DAYS

**MON:** Audit your headline.
**TUE:** Film the Reel.
**WED:** Post the poll.
**THU:** Post the Reel.
**FRI:** Reply to DMs.
**SAT:** Film the next one.
**SUN:** Review the numbers.`;

let n = 0;
const msg = (role: "user" | "assistant", content: string, over: Partial<ChatMessage> = {}): ChatMessage => ({ id: `m${++n}`, role, content, timestamp: "2026-12-22T10:00:00Z", ...over });
const script = (id: string, day: number): VideoScript => ({ id, length: "About 25 seconds", title: `Video ${id}`, hook: '"Hi"', openingShot: "", say: "Words.", film: "Shot", onScreenText: "", cta: "DM us", day });

describe("Dates as calendar days", () => {
  test("knows real days, and works across months and years", () => {
    assert.ok(isYmd("2026-12-22"));
    assert.ok(!isYmd("2026-02-30"));
    assert.ok(!isYmd("22/12/2026"));
    assert.equal(weekdayOf("2026-12-22"), "TUE");
    assert.equal(addDays("2026-12-29", 6), "2027-01-04");
    assert.equal(addDays("2027-02-27", 2), "2027-03-01");
    assert.equal(shortDayDate("2027-01-04"), "Mon 4 Jan");
  });

  test("today is the browser's own date, not UTC's", () => {
    // 1 a.m. on 23 December in the machine's own time zone
    assert.equal(localYmd(new Date(2026, 11, 23, 1, 0)), "2026-12-23");
  });

  test("the week starts on the start date's weekday, or Monday without one", () => {
    assert.deepEqual(weekCodes(firstDayOf("2026-12-22")), ["TUE", "WED", "THU", "FRI", "SAT", "SUN", "MON"]);
    assert.deepEqual(weekCodes(firstDayOf(undefined)), ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]);
  });

  test("the answer to the question becomes a date the server accepts", () => {
    const now = new Date("2026-12-22T06:00:00Z");
    assert.equal(chosenStart("today", "2026-12-22"), "2026-12-22");
    assert.equal(chosenStart("2027-01-01", "2026-12-22"), "2027-01-01");
    assert.equal(chosenStart("2026-12-20", "2026-12-22"), "2026-12-22", "a picked day that has passed becomes today");
    assert.equal(chosenStart("", "2026-12-22"), undefined);
    assert.equal(startAnswerText("today", "2026-12-22"), "Today, Tuesday 22 December");
    assert.equal(startAnswerText("2027-01-01", "2026-12-22"), "Friday 1 January");
    assert.equal(cleanStartDate("2026-12-23", now), "2026-12-23", "India is a day ahead of UTC late at night");
    assert.equal(cleanStartDate("2027-02-20", now), "2027-02-20");
    assert.equal(cleanStartDate("2027-03-30", now), undefined, "too far ahead");
    assert.equal(cleanStartDate("2026-12-01", now), undefined, "in the past");
    assert.equal(cleanStartDate("today", now), undefined);
  });
});

describe("Starting today, Tuesday 22 December 2026", () => {
  const strategy = msg("assistant", TUESDAY_STRATEGY, { startDate: "2026-12-22" });
  const plan = planOf(strategy);

  test("the week runs Tuesday to Monday, 22 to 28 December, in the order written", () => {
    assert.deepEqual(plan.days.map((d) => d.day), ["TUE", "WED", "THU", "FRI", "SAT", "SUN", "MON"]);
    assert.deepEqual(plan.days.map((d) => d.date), ["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"]);
    assert.equal(plan.days[0].task, "Rewrite your Instagram bio around one promise.", "words unchanged");
  });

  test("days are named with their dates", () => {
    assert.equal(dayLabel(plan.days[0]), "Tuesday 22 Dec");
    assert.equal(dayShortLabel(plan.days[6]), "Mon 28 Dec");
  });

  test("Loopy's saved plan gets the same dates, in its saved order", () => {
    const saved = { ...plan, days: plan.days.map((d) => ({ ...d, date: undefined })), source: "ai" as const };
    const laidOut = planOf({ ...strategy, plan: saved });
    assert.equal(laidOut.days[0].date, "2026-12-22");
    assert.equal(laidOut.days[6].date, "2026-12-28");
  });

  test("the next day to do follows the calendar", () => {
    assert.equal(nextDayIndex(plan, [], "2026-12-20"), 0, "before the start: day 1");
    assert.equal(nextDayIndex(plan, [], "2026-12-24"), 2, "Thursday: today's day, even with Tuesday and Wednesday open");
    assert.equal(nextDayIndex(plan, [2], "2026-12-24"), 3, "today done: the next one");
    assert.equal(nextDayIndex(plan, [6], "2027-01-10"), 0, "the week is over: the first one still open");
    assert.equal(nextDayIndex(plan, [0, 1, 2, 3, 4, 5, 6], "2026-12-24"), -1);
    assert.equal(todayIndex(plan, "2026-12-24"), 2);
    assert.equal(todayIndex(plan, "2027-01-10"), -1);
  });

  test("script cards, the mind map and Loopy's context name the dated day", () => {
    const labels = scriptDayLabels([script("s1", 1), script("s2", 3), script("s3", 3)], plan);
    assert.equal(labels.s1, "Tuesday 22 Dec");
    assert.equal(labels.s2, "Thursday 24 Dec, video 1 of 2");
    const map = mindMapFromPlan(plan, [], "Acme", []);
    const days = map.branches.find((b) => b.kind === "days")!;
    assert.equal(days.leaves[0].label, `Tue 22 Dec · ${plan.days[0].title}`);
    assert.equal(days.leaves[0].title, `Tuesday 22 Dec: ${plan.days[0].title}`);
    const context = sectionContextFor("strategy", strategy);
    assert.match(context, /- Tue 22 Dec: /);
    assert.match(context, /\(TUE to MON, one line a day/);
  });

  test("the strategy prompt tells Loopy the day and the order, and nothing else changes", () => {
    const onboarding: OnboardingInput = { website: "https://brand.example", role: "", industry: "", stage: "", coreOffer: "", audience: [], salesChannels: [], biggestHeadache: "", thirtyDayGoal: "" };
    const ask = (startDate?: string) =>
      buildConversationalAdvisorPrompt({
        question: "Build a prioritized 7-Day execution strategy for Acme.",
        companyIntel: profile(),
        competitorIntel: [],
        marketIntel: undefined,
        diagnosis: null,
        onboardingInput: { ...onboarding, startDate },
      });
    const dated = ask("2026-12-22");
    assert.match(dated, /breakdown \(TUE through MON\)/);
    assert.match(dated, /Day 1 is Tuesday 22 December 2026, the day the founder chose to start, so the 7 DAYS run Tuesday 22 December to Monday 28 December: write them in this order, TUE, WED, THU, FRI, SAT, SUN, MON\./);
    assert.match(dated, / {7}\*\*TUE:\*\* \[Action\]\n {7}\*\*WED:\*\* \[Action\][\s\S]* {7}\*\*MON:\*\* \[Action\]\n {7}```/);

    const old = ask(undefined);
    assert.match(old, /breakdown \(MON through SUN\) with one actionable task per day\. Each task should be a short, clear instruction \(one line, no fluff\)\. Format:/);
    assert.ok(old.includes(["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"].map((d) => `       **${d}:** [Action]`).join("\n")));
    assert.doesNotMatch(old, /Day 1 is/);
    assert.equal(weekOrderNote(undefined), "");
  });
});

describe("Starting on a later day", () => {
  test("Friday 1 January 2027: FRI to THU, 1 to 7 January", () => {
    const text = MONDAY_STRATEGY.replace("## 7 DAYS\n\n", "## 7 DAYS\n\n**FRI:** Open the shop.\n").replace(/\*\*FRI:\*\* Reply to DMs\.\n/, "");
    const plan = planOf(msg("assistant", text, { startDate: "2027-01-01" }));
    assert.deepEqual(plan.days.map((d) => d.day), ["FRI", "SAT", "SUN", "MON", "TUE", "WED", "THU"]);
    assert.equal(plan.days[0].date, "2027-01-01");
    assert.equal(plan.days[6].date, "2027-01-07");
    assert.equal(plan.days[0].task, "Open the shop.");
  });

  test("Tuesday 29 December crosses into the new year: 29 December to 4 January 2027", () => {
    const plan = planOf(msg("assistant", TUESDAY_STRATEGY, { startDate: "2026-12-29" }));
    assert.equal(plan.days[0].date, "2026-12-29");
    assert.equal(plan.days[3].date, "2027-01-01");
    assert.equal(plan.days[6].date, "2027-01-04");
    assert.equal(dayShortLabel(plan.days[6]), "Mon 4 Jan");
  });

  test("a day left out keeps the others on their own dates", () => {
    const six = TUESDAY_STRATEGY.replace("**SUN:** Post a carousel of customer reviews.\n", "");
    const plan = planOf(msg("assistant", six, { startDate: "2026-12-22" }));
    assert.deepEqual(plan.days.map((d) => d.day), ["TUE", "WED", "THU", "FRI", "SAT", "MON"]);
    assert.equal(plan.days[5].date, "2026-12-28");
  });
});

describe("Lining the written week up with the start date", () => {
  test("days written Monday first for a Tuesday start keep their order and words; only the names move along", () => {
    const aligned = alignWeek(MONDAY_STRATEGY, "TUE");
    assert.match(aligned, /\*\*TUE:\*\* Audit your headline\.\n\*\*WED:\*\* Film the Reel\./);
    assert.match(aligned, /\*\*MON:\*\* Review the numbers\.$/);
    assert.equal(aligned.replace(/\*\*[A-Z]{3}:\*\*/g, ""), MONDAY_STRATEGY.replace(/\*\*[A-Z]{3}:\*\*/g, ""), "nothing else changes");
    assert.deepEqual(planSteps(aligned, "TUE"), planSteps(MONDAY_STRATEGY));
  });

  test("a week already in the right order, even with a day left out, is left alone", () => {
    assert.equal(alignWeek(TUESDAY_STRATEGY, "TUE"), TUESDAY_STRATEGY);
    const six = TUESDAY_STRATEGY.replace("**SUN:** Post a carousel of customer reviews.\n", "");
    assert.equal(alignWeek(six, "TUE"), six);
    assert.equal(alignWeek(MONDAY_STRATEGY, "MON"), MONDAY_STRATEGY);
  });

  test("full day names keep their style", () => {
    const names = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
    const text = `## 7 DAYS\n\n${names.map((d, i) => `- ${d}: step ${i + 1}`).join("\n")}`;
    const fridayFirst = ["Friday", "Saturday", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday"];
    assert.equal(alignWeek(text, "FRI"), `## 7 DAYS\n\n${fridayFirst.map((d, i) => `- ${d}: step ${i + 1}`).join("\n")}`);
  });

  test("a plan without a 7 DAYS heading, or with a day written twice, isn't touched", () => {
    assert.equal(alignWeek("MON: a\nTUE: b\nWED: c", "FRI"), "MON: a\nTUE: b\nWED: c");
    const twice = "## 7 DAYS\n\nMON: a\nTUE: b\nMON: c";
    assert.equal(alignWeek(twice, "FRI"), twice);
  });
});

describe("The next week carries on from the start date", () => {
  const strategy = msg("assistant", TUESDAY_STRATEGY, { startDate: "2026-12-22", doneDays: [0, 1] });

  test("Loopy is told the dates and its days run Tuesday to Monday", () => {
    assert.equal(weekSpan("2026-12-22", 2), "Tuesday 29 December to Monday 4 January");
    const days = cleanWeekDays({ days: Array.from({ length: 7 }, (_, i) => ({ title: `Day ${i + 1}`, task: `Do thing ${i + 1}.` })) }, "2026-12-22");
    assert.deepEqual(days.map((d) => d.day), ["TUE", "WED", "THU", "FRI", "SAT", "SUN", "MON"]);
    assert.deepEqual(cleanWeekDays({ days: Array.from({ length: 7 }, (_, i) => ({ task: `x${i}` })) }).map((d) => d.day)[0], "MON", "older analyses: Monday first");
  });

  test("week 2 is dated 29 December to 4 January, in the answer, the weeks and the sheet", () => {
    const week2 = cleanWeekDays({ days: Array.from({ length: 7 }, (_, i) => ({ title: `Week two ${i + 1}`, task: `Next thing ${i + 1}.` })) }, "2026-12-22");
    const answer = weekPlanAnswer(withDates(week2, "2026-12-22", 2), 2, 0);
    assert.match(answer, /- \*\*Tuesday 29 Dec:\*\* Next thing 1\./);
    assert.match(answer, /- \*\*Monday 4 Jan:\*\* Next thing 7\./);

    const messages = [
      msg("user", "Build a prioritized 7-Day execution strategy for Acme."),
      strategy,
      msg("user", "give me next week plan", { section: "strategy" }),
      msg("assistant", answer, { section: "strategy", week: { n: 2, strategyId: strategy.id, days: week2 } }),
    ];
    const weeks = contentWeeks(messages, strategy);
    assert.equal(weeks.length, 2);
    assert.equal(weeks[0].days[0].date, "2026-12-22");
    assert.deepEqual(weeks[0].doneDays, [0, 1], "ticked days stay as they were");
    assert.equal(weeks[1].days[0].date, "2026-12-29");
    assert.equal(weeks[1].days[6].date, "2027-01-04");

    const [sheet] = contentSheets(weeks);
    const bands = sheet.rows.filter((r) => "band" in r).map((r) => (r as { band: string }).band);
    assert.deepEqual(bands, ["Week 1, 22 Dec to 28 Dec:  7 days", "Week 2, 29 Dec to 4 Jan:  7 days"]);
    const firstDay = sheet.rows.find((r) => "cells" in r) as { cells: unknown[] };
    assert.equal(firstDay.cells[1], "Tuesday 22 Dec");

    // The daily emails read week 2 from its answer, in the same order, with its own dates
    const found = latestPlan(messages)!;
    assert.equal(found.week, 2);
    assert.deepEqual(found.days, ["TUE", "WED", "THU", "FRI", "SAT", "SUN", "MON"]);
    assert.deepEqual(planStepDates(found)?.slice(0, 2), ["2026-12-29", "2026-12-30"]);
  });
});

describe("An analysis from before the question (no start date)", () => {
  const strategy = msg("assistant", MONDAY_STRATEGY, { doneDays: [0] });
  const plan = planOf(strategy);

  test("stays Monday first, with no dates anywhere", () => {
    assert.deepEqual(plan.days.map((d) => d.day), ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]);
    assert.ok(plan.days.every((d) => d.date === undefined));
    assert.equal(dayLabel(plan.days[0]), "Monday");
    assert.equal(dayShortLabel(plan.days[0]), "Mon");
    assert.equal(dateOfDay(undefined, "MON"), undefined);
    assert.deepEqual(withDates(plan.days, undefined), plan.days);
  });

  test("the next day is still the first one not ticked off, whatever the date", () => {
    assert.equal(nextDayIndex(plan, strategy.doneDays, "2026-12-24"), 1);
    assert.equal(todayIndex(plan, "2026-12-24"), -1);
  });

  test("a Tuesday-first text is read Monday first, exactly as before", () => {
    assert.deepEqual(planDaysFrom(TUESDAY_STRATEGY).map((d) => d.day), ["MON", "TUE", "WED", "THU", "FRI", "SAT", "SUN"]);
    assert.deepEqual(planSteps("WED: c\nMON: a\nTUE: b"), ["a", "b", "c"]);
  });

  test("its script cards, map and sheet read as before", () => {
    assert.equal(scriptDayLabels([script("s1", 2)], plan).s1, "Tuesday");
    const days = mindMapFromPlan(plan, [], "Acme", [0]).branches.find((b) => b.kind === "days")!;
    assert.equal(days.leaves[0].label, "Mon · Audit your headline");
    const weeks = contentWeeks([strategy], strategy);
    const [sheet] = contentSheets(weeks);
    assert.equal((sheet.rows[0] as { band: string }).band, "Week 1:  7 days");
    assert.match(sectionContextFor("strategy", strategy), /\(MON to SUN, one line a day/);
  });

  test("its emails have no dates and start at once", () => {
    const found = latestPlan([strategy])!;
    assert.equal(found.startDate, undefined);
    assert.equal(planStepDates(found), undefined);
    assert.deepEqual(emailStart(undefined, "2026-12-22"), { first: 0, sendNow: true });
    const html = planEmailHtml({ company: "Acme", steps: found.steps, stepIndex: 0, planUrl: "https://x", manageUrl: "https://y" });
    assert.match(html, />Day 1 of 7<\/h1>/);
  });
});

describe("Daily emails for a plan with dates", () => {
  const dates = ["2026-12-22", "2026-12-23", "2026-12-24", "2026-12-25", "2026-12-26", "2026-12-27", "2026-12-28"];

  test("today's step goes now; days gone are skipped; a later start waits", () => {
    assert.deepEqual(emailStart(dates, "2026-12-22"), { first: 0, sendNow: true, dates });
    assert.deepEqual(emailStart(dates, "2026-12-24"), { first: 2, sendNow: true, dates });
    assert.deepEqual(emailStart(dates, "2026-12-20"), { first: 0, sendNow: false, dates });
    assert.deepEqual(emailStart(dates, "2027-01-05"), { first: 0, sendNow: true }, "a week that's over sends as before, without dates");
  });

  test("a step never goes out before its date", () => {
    assert.ok(!stepDue(dates, 3, "2026-12-24"));
    assert.ok(stepDue(dates, 3, "2026-12-25"));
    assert.ok(stepDue([], 3, "2026-12-01"), "no dates: as before");
  });

  test("the email says which date the day is", () => {
    const strategy = msg("assistant", TUESDAY_STRATEGY, { startDate: "2026-12-22" });
    const found = latestPlan([strategy])!;
    assert.deepEqual(found.days, ["TUE", "WED", "THU", "FRI", "SAT", "SUN", "MON"]);
    const input = { company: "Acme", steps: found.steps, stepIndex: 0, dates: planStepDates(found), planUrl: "https://x", manageUrl: "https://y" };
    assert.match(planEmailHtml(input), /Day 1 of 7<span[^>]*> · Tuesday 22 December<\/span>/);
    assert.match(planEmailText(input), /^Day 1 of 7 of your plan for Acme, Tuesday 22 December\./);
    assert.match(planEmailText(input), /Next, Wednesday 23 December: Film a Reel/);
  });

  test("a later week's answer with dated day names still reads as a plan", () => {
    assert.deepEqual(planSteps("## Week 2: 7 days\n- **Tuesday 29 Dec:** one\n- **Wednesday 30 Dec:** two\n- **Thursday 31 Dec:** three", "TUE"), ["one", "two", "three"]);
  });
});
