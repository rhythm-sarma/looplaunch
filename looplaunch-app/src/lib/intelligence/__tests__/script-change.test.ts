import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { FakeSupabase } from "../../db/__tests__/fake-supabase";
import { latestPlan, planSteps } from "@/lib/plan-email/plan";
import { followPlanChange } from "@/lib/plan-email/service";
import { contentSheets } from "../content-sheet";
import { contentWeeks, weekAnswer, weekPlanAnswer } from "../content-weeks";
import { mindMapFromPlan, planOf, sevenDayPrompt, withDates } from "../plan";
import {
  approveScriptChange,
  cleanScriptOption,
  findTarget,
  isFreshOption,
  matchScriptTarget,
  normaliseAsk,
  optionBrief,
  proposalContent,
  scriptChangeTargets,
  withOption,
} from "../script-change";
import { getSession, updateMessages } from "../store";
import type { ChatMessage, PlanDay, ScriptChange, ScriptOption, StrategyPlan, VideoScript } from "../types";

const STRATEGY = `Your week starts today.

## THE BIG IDEA

Be the shoe brand that answers every runner the same day.

## 7 DAYS

**TUE:** Rewrite your Instagram bio around one promise.
**WED:** Film a Reel showing the shoes on a morning run.
**THU:** Post the Reel and reply to every comment.
**FRI:** Message ten past buyers on WhatsApp.
**SAT:** Film a Reel of a customer review.
**SUN:** Post a carousel of reviews.
**MON:** Check the numbers and plan the next week.

## STOP

- Posting product photos with no hook.

## Positioning

Be the one that ships the same day.`;

const day = (code: string, title: string, task: string): PlanDay => ({ day: code, title, task, minutes: 30, steps: [`Do ${title}`], why: `Why ${title}` });
const PLAN: StrategyPlan = {
  bigIdea: { line: "Answer every runner the same day", detail: "Speed is the promise." },
  northStar: { metric: "DMs answered within an hour", how: "Check each evening." },
  killSignal: { signal: "Fewer than 5 DMs by Sunday", action: "Change the hook." },
  days: [
    day("TUE", "Fix the bio", "Rewrite your Instagram bio around one promise."),
    day("WED", "Film the run Reel", "Film a Reel showing the shoes on a morning run."),
    day("THU", "Post and reply", "Post the Reel and reply to every comment."),
    day("FRI", "Message past buyers", "Message ten past buyers on WhatsApp."),
    day("SAT", "Film a review Reel", "Film a Reel of a customer review."),
    day("SUN", "Share reviews", "Post a carousel of reviews."),
    day("MON", "Plan next week", "Check the numbers and plan the next week."),
  ],
  stop: ["Posting product photos with no hook."],
  start: ["Replying within an hour."],
  sections: [{ title: "Positioning", body: "Be the one that ships the same day." }],
  source: "ai",
};

const script = (id: string, dayNo: number | undefined, title: string, over: Partial<VideoScript> = {}): VideoScript => ({
  id,
  length: "About 25 seconds",
  title,
  hook: `"${title}?"`,
  openingShot: "Close-up",
  say: `Words for ${title}.`,
  film: "Shot one\nShot two",
  onScreenText: "Same day",
  cta: "DM us PRICE",
  ...(dayNo ? { day: dayNo } : {}),
  ...over,
});

const at = "2026-12-22T10:00:00Z";
const msg = (id: string, role: "user" | "assistant", content: string, over: Partial<ChatMessage> = {}): ChatMessage => ({ id, role, content, timestamp: at, ...over });

/** A Tuesday 22 Dec strategy, laid out, with scripts on days 1 (Tue), 2 (Wed) and 5 (Sat), Tuesday ticked off */
function analysis(startDate: string | null = "2026-12-22"): ChatMessage[] {
  return [
    msg("p", "user", sevenDayPrompt("Stride")),
    msg("s", "assistant", STRATEGY, {
      ...(startDate ? { startDate } : {}),
      plan: PLAN,
      doneDays: [0],
      scripts: [
        script("s1", 1, "Bio in 3 seconds", { caption: { firstLine: "Old caption", body: "Old", ask: "Save it", hashtags: ["#run"], searchTerms: [] }, hookOptions: [{ formula: "Question", hook: "Why?", onScreenText: "", why: "" }], status: "editing" }),
        script("s2", 2, "Morning run test"),
        script("s3", 5, "Customer review"),
        script("s4", undefined, "Anytime video"),
      ],
    }),
  ];
}

/** Week 2 written whole: its plan on one answer, its scripts on another */
function withWeek2(messages: ChatMessage[]): ChatMessage[] {
  const days2: PlanDay[] = ["TUE", "WED", "THU", "FRI", "SAT", "SUN", "MON"].map((c, i) => day(c, `Week 2 day ${i + 1}`, `Week two task ${i + 1}.`));
  const scripts2 = [script("s1", 1, "Week two opener"), script("s2", 4, "Week two proof")];
  const dated = withDates(days2, messages[1].startDate, 2);
  return [
    ...messages,
    msg("q2", "user", "Give me next week's plan"),
    msg("w2p", "assistant", weekPlanAnswer(dated, 2, 2), { week: { n: 2, strategyId: "s", days: days2 } }),
    msg("q2c", "user", "Week 2 scripts", { section: "content" }),
    msg("w2s", "assistant", weekAnswer(scripts2, 2, dated, true), { section: "content", week: { n: 2, strategyId: "s" }, scripts: scripts2 }),
  ];
}

const OPTION: ScriptOption = {
  script: script("x", undefined, "Fit check on the street", { caption: { firstLine: "New caption", body: "New", ask: "Comment FIT", hashtags: ["#runindia"], searchTerms: [] } }),
  day: { title: "Film the fit check", task: "Film a fit check Reel on your street at 7 am.", steps: ["Lay out the shoes", "Film three angles", "Post by 9 am"], why: "Buyers want to see them on real feet." },
};

function proposal(messages: ChatMessage[], change: Partial<ScriptChange> = {}): ChatMessage[] {
  const c: ScriptChange = { strategyId: "s", holderId: "s", scriptId: "s1", week: 1, day: 1, dayLabel: "Tuesday 22 Dec", options: [OPTION], ...change };
  return [...messages, msg("cq", "user", "Change Tuesday's script", { section: "content" }), msg("ca", "assistant", proposalContent(c), { section: "content", scriptChange: c })];
}

/** Applies approve's patches the way updateMessages saves them */
function apply(messages: ChatMessage[], answerId: string, option: number): ChatMessage[] {
  const patches = approveScriptChange(messages, answerId, option);
  assert.ok(Array.isArray(patches), String(patches));
  const byId = new Map(patches.map((p) => [p.id, p.patch]));
  return messages.map((m) => (byId.has(m.id) ? { ...m, ...byId.get(m.id) } : m));
}

describe("The Content tab's chips: one per day that has a script", () => {
  test("in plan order, named by the plan's real days; days without a script and scripts without a day get none", () => {
    const messages = analysis();
    const targets = scriptChangeTargets(messages, messages[1]);
    assert.deepEqual(
      targets.map((t) => t.label),
      ["Change Tuesday's script", "Change Wednesday's script", "Change Saturday's script"]
    );
    assert.deepEqual(targets.map((t) => [t.scriptId, t.day, t.week, t.holderId, t.dayLabel]), [
      ["s1", 1, 1, "s", "Tuesday 22 Dec"],
      ["s2", 2, 1, "s", "Wednesday 23 Dec"],
      ["s3", 5, 1, "s", "Saturday 26 Dec"],
    ]);
  });

  test("no scripts, no chips", () => {
    const messages = analysis();
    const bare = [messages[0], { ...messages[1], scripts: undefined }];
    assert.deepEqual(scriptChangeTargets(bare, bare[1]), []);
  });

  test("a plan without dates names the weekday only, Monday first as before", () => {
    const messages = analysis(null);
    const plain = [messages[0], { ...messages[1], content: STRATEGY.replace(/\*\*TUE:\*\*[^\n]*\n([\s\S]*?)(\*\*MON:\*\*[^\n]*)/, (_m, mid, mon) => `${mon}\n**TUE:** Rewrite your Instagram bio around one promise.\n${mid}`.trimEnd()), plan: { ...PLAN, days: [PLAN.days[6], ...PLAN.days.slice(0, 6)] } }];
    assert.deepEqual(scriptChangeTargets(plain, plain[1]).map((t) => [t.label, t.dayLabel]), [
      ["Change Monday's script", "Monday"],
      ["Change Tuesday's script", "Tuesday"],
      ["Change Friday's script", "Friday"],
    ]);
  });

  test("with scripts in two weeks, every chip names its date, so the two Tuesdays differ", () => {
    const messages = withWeek2(analysis());
    assert.deepEqual(scriptChangeTargets(messages, messages[1]).map((t) => t.label), [
      "Change Tue 22 Dec script",
      "Change Wed 23 Dec script",
      "Change Sat 26 Dec script",
      "Change Tue 29 Dec script",
      "Change Fri 1 Jan script",
    ]);
    const week2 = scriptChangeTargets(messages, messages[1]).filter((t) => t.week === 2);
    assert.deepEqual(week2.map((t) => [t.holderId, t.scriptId]), [["w2s", "s1"], ["w2s", "s2"]]);
  });

  test("two weeks without dates name the week", () => {
    const base = analysis(null);
    const messages = withWeek2(base);
    assert.equal(scriptChangeTargets(messages, messages[1])[3].label, "Change week 2 Tuesday script");
  });

  test("a second video on the same day gets its own chip", () => {
    const messages = analysis();
    messages[1] = { ...messages[1], scripts: [...messages[1].scripts!, script("s5", 1, "Second Tuesday video")] };
    assert.deepEqual(scriptChangeTargets(messages, messages[1]).slice(0, 2).map((t) => t.label), ["Change Tuesday's script", "Change Tuesday's second script"]);
  });
});

describe("Typing it runs the same flow; anything else stays a question", () => {
  const messages = analysis();
  const targets = scriptChangeTargets(messages, messages[1]);
  test("the chip's words, typed any reasonable way", () => {
    for (const typed of ["Change Tuesday's script", "change tuesday script", "Please rewrite Tuesday's script!", "change the script for tuesday", "Redo tue script", "change tuesdays script", "Change Tue 22 Dec script"]) {
      assert.equal(matchScriptTarget(typed, targets)?.scriptId, "s1", typed);
    }
    assert.equal(matchScriptTarget("change saturday's script", targets)?.scriptId, "s3");
  });
  test("days without a script, other questions and vague asks don't match", () => {
    for (const typed of ["change Thursday's script", "What should I post on Tuesday?", "change the script", "Change Tuesday's hook", "make tuesday's script funnier please"]) {
      assert.equal(matchScriptTarget(typed, targets), null, typed);
    }
  });
  test("with two weeks, a bare weekday is ambiguous, the date isn't", () => {
    const two = withWeek2(analysis());
    const t2 = scriptChangeTargets(two, two[1]);
    assert.equal(matchScriptTarget("change tuesday's script", t2), null);
    assert.equal(matchScriptTarget("change tue 29 dec script", t2)?.holderId, "w2s");
    assert.equal(normaliseAsk("Can you  change  the script on Tuesday 02 Jan?"), "change tuesday 2 jan script");
  });
});

describe("Writing options", () => {
  test("an option keeps the old script's id and day, needs the day's entry when the day can change, and must be new", () => {
    const messages = analysis();
    const found = findTarget(messages, { strategyId: "s", holderId: "s", scriptId: "s1", week: 1 })!;
    const raw = { script: { title: "Fit check", hook: '"Fit check?"', say: "Look at these.", film: "One", cta: "DM", day: 4, caption: { firstLine: "Hi", body: "B", ask: "Save", hashtags: ["#a"] } }, day: { title: "Fit check day", task: "Film the fit check.", steps: ["Film"], why: "Proof." } };
    const option = cleanScriptOption(raw, found.script, true)!;
    assert.equal(option.script.id, "s1");
    assert.equal(option.script.day, 1);
    assert.equal(option.day?.task, "Film the fit check.");
    assert.equal(cleanScriptOption({ script: raw.script }, found.script, true), null, "the day's entry is part of the option");
    assert.ok(cleanScriptOption({ script: raw.script }, found.script, false));
    assert.ok(isFreshOption(option, found.script, { options: [] }));
    assert.ok(!isFreshOption({ ...option, script: { ...option.script, title: "Bio in 3 seconds!" } }, found.script, { options: [] }), "same as the current one");
    assert.ok(!isFreshOption(option, found.script, { options: [option] }), "same as one already offered");
  });

  test("Loopy is told the day, the other days, the script to replace and the options already offered", () => {
    const messages = proposal(analysis());
    const change = messages.at(-1)!.scriptChange!;
    const brief = optionBrief(findTarget(messages, change)!, change);
    assert.equal(brief.day.label, "Tuesday 22 Dec");
    assert.equal(brief.otherDays.length, 6);
    assert.equal(brief.current.title, "Bio in 3 seconds");
    assert.deepEqual(brief.avoid.map((a) => a.title), ["Fit check on the street"]);
    assert.deepEqual(brief.otherScripts.map((s) => s.title), ["Morning run test", "Customer review", "Anytime video"]);
    assert.equal(brief.withDay, true);
    const more = withOption(change, { ...OPTION, script: { ...OPTION.script, title: "Another" } });
    assert.equal(more.options.length, 2);
    assert.match(proposalContent(more), /option 2: "Another"/);
  });
});

describe("Use this script: only the approved day's entry changes", () => {
  test("the strategy keeps every other word; that day's line and plan entry take the new script's", () => {
    const before = proposal(analysis());
    const after = apply(before, "ca", 0);
    const was = before[1];
    const now = after[1];

    // The strategy's text: only the words after "**TUE:**" change
    const a = was.content.split("\n");
    const b = now.content.split("\n");
    assert.equal(a.length, b.length);
    const changed = a.flatMap((line, i) => (line !== b[i] ? [i] : []));
    assert.deepEqual(changed, [a.indexOf("**TUE:** Rewrite your Instagram bio around one promise.")]);
    assert.equal(b[changed[0]], "**TUE:** Film a fit check Reel on your street at 7 am.");

    // The laid-out plan: only that day's entry; big idea, North Star, kill signal, other days, stop, start, sections as they were
    const { days: daysWas, ...restWas } = was.plan!;
    const { days: daysNow, ...restNow } = now.plan!;
    assert.deepEqual(restNow, restWas);
    assert.deepEqual(daysNow.slice(1), daysWas.slice(1));
    assert.deepEqual(daysNow[0], { day: "TUE", minutes: 30, title: "Film the fit check", task: "Film a fit check Reel on your street at 7 am.", steps: ["Lay out the shoes", "Film three angles", "Post by 9 am"], why: "Buyers want to see them on real feet." });

    // The ticked days and the other scripts stay; the start date too
    assert.deepEqual(now.doneDays, [0]);
    assert.equal(now.startDate, "2026-12-22");
    assert.deepEqual(now.scripts!.slice(1), was.scripts!.slice(1));
  });

  test("the script is replaced: its own caption, no old hook lab, back to 'to film'", () => {
    const after = apply(proposal(analysis()), "ca", 0);
    const s1 = after[1].scripts![0];
    assert.equal(s1.id, "s1");
    assert.equal(s1.day, 1);
    assert.equal(s1.title, "Fit check on the street");
    assert.equal(s1.caption?.firstLine, "New caption");
    assert.equal(s1.hookOptions, undefined);
    assert.equal(s1.status, undefined);
  });

  test("the card shows it's in the plan, and can't be approved twice", () => {
    const after = apply(proposal(analysis()), "ca", 0);
    const card = after.at(-1)!;
    assert.equal(card.scriptChange!.approved, 0);
    assert.match(card.content, /is in the plan now/);
    assert.equal(typeof approveScriptChange(after, "ca", 0), "string");
  });

  test("every tab, download and email reads the new day", () => {
    const after = apply(proposal(analysis()), "ca", 0);
    const plan = planOf(after[1]);
    assert.equal(plan.days[0].title, "Film the fit check");
    assert.equal(plan.days[0].date, "2026-12-22");
    // Mind map
    const map = mindMapFromPlan(plan, after[1].scripts, "Stride", after[1].doneDays);
    const days = map.branches.find((b) => b.kind === "days")!.leaves;
    assert.equal(days[0].label, "Tue 22 Dec · Film the fit check");
    assert.equal(days[0].detail, "Film a fit check Reel on your street at 7 am.");
    assert.ok(map.branches.find((b) => b.kind === "content")!.leaves.some((l) => l.label === "Fit check on the street"));
    // Excel / Google Sheet
    const sheets = JSON.stringify(contentSheets(contentWeeks(after, after[1])));
    assert.ok(sheets.includes("Film a fit check Reel on your street at 7 am."));
    assert.ok(sheets.includes("Fit check on the street"));
    assert.ok(!sheets.includes("Rewrite your Instagram bio"));
    // Daily emails (they read the "7 DAYS" lines)
    assert.equal(planSteps(after[1].content, "TUE")[0], "Film a fit check Reel on your street at 7 am.");
    assert.equal(latestPlan(after)!.steps[0], "Film a fit check Reel on your street at 7 am.");
  });

  test("a parsed plan (not laid out yet) changes its line only", () => {
    const base = analysis();
    base[1] = { ...base[1], plan: undefined };
    const after = apply(proposal(base), "ca", 0);
    assert.equal(after[1].plan, undefined);
    assert.equal(planOf(after[1]).days[0].task, "Film a fit check Reel on your street at 7 am.");
  });

  test("deleting the proposal afterwards leaves the plan as approved", () => {
    const after = apply(proposal(analysis()), "ca", 0);
    const deleted = after.filter((m) => m.id !== "ca" && m.id !== "cq");
    assert.equal(planOf(deleted[1]).days[0].title, "Film the fit check");
    assert.equal(deleted[1].scripts![0].title, "Fit check on the street");
  });

  test("week 2: its script, its block in the answer, and its own day change; week 1 doesn't", () => {
    const before = proposal(withWeek2(analysis()), { holderId: "w2s", scriptId: "s2", week: 2, day: 4, dayLabel: "Friday 1 Jan" });
    const after = apply(before, "ca", 0);
    const byId = (list: ChatMessage[], id: string) => list.find((m) => m.id === id)!;
    assert.deepEqual(byId(after, "s"), byId(before, "s"), "week 1 is untouched");
    const scripts = byId(after, "w2s");
    assert.equal(scripts.scripts![1].title, "Fit check on the street");
    assert.equal(scripts.scripts![0].title, "Week two opener");
    assert.match(scripts.content, /### Script 2: Fit check on the street/);
    assert.match(scripts.content, /### Script 1: Week two opener/);
    assert.ok(!scripts.content.includes("Week two proof"));
    const planned = byId(after, "w2p");
    assert.equal(planned.week!.days![3].task, "Film a fit check Reel on your street at 7 am.");
    assert.deepEqual(planned.week!.days!.filter((_, i) => i !== 3), byId(before, "w2p").week!.days!.filter((_, i) => i !== 3));
    assert.match(planned.content, /- \*\*Friday 1 Jan:\*\* Film a fit check Reel on your street at 7 am\./);
    const week2 = contentWeeks(after, after[1])[1];
    assert.equal(week2.days[3].title, "Film the fit check");
    assert.equal(week2.days[3].date, "2027-01-01");
  });

  test("a later week with no days of its own: only the script changes", () => {
    const base = analysis();
    const scripts2 = [script("s1", 2, "Week two opener")];
    const messages = [...base, msg("q2c", "user", "Week 2 scripts", { section: "content" }), msg("w2s", "assistant", weekAnswer(scripts2, 2, []), { section: "content", week: { n: 2, strategyId: "s" }, scripts: scripts2 })];
    const found = findTarget(messages, { strategyId: "s", holderId: "w2s", scriptId: "s1", week: 2 })!;
    assert.equal(found.dayHolder, undefined);
    const after = apply(proposal(messages, { holderId: "w2s", scriptId: "s1", week: 2, day: 2, options: [{ script: OPTION.script }] }), "ca", 0);
    assert.deepEqual(after[1], messages[1]);
    assert.equal(after.find((m) => m.id === "w2s")!.scripts![0].title, "Fit check on the street");
  });

  test("a script that's gone can't be approved", () => {
    const messages = proposal(analysis());
    messages[1] = { ...messages[1], scripts: messages[1].scripts!.filter((s) => s.id !== "s1") };
    assert.equal(approveScriptChange(messages, "ca", 0), "That script isn't in your plan any more.");
    assert.equal(typeof approveScriptChange(proposal(analysis()), "ca", 3), "string");
  });
});

describe("Saved together", () => {
  const row = (messages: ChatMessage[]) => ({
    id: "sc1",
    user_id: "asha",
    status: "ready",
    onboarding_input: { website: "https://stride.in" },
    company_intelligence: { name: "Stride" },
    messages,
    created_at: "2026-12-01T00:00:00.000Z",
    updated_at: "v1",
  });

  test("approving saves the script, the day and the card in one save, and survives a reload", async () => {
    const db = new FakeSupabase({ sessions: [row(proposal(analysis()))] }).install();
    const session = (await getSession("sc1"))!;
    db.take();
    const patches = approveScriptChange(session.messages!, "ca", 0);
    assert.ok(Array.isArray(patches));
    const saved = await updateMessages("sc1", patches);
    assert.equal(saved?.length, 2, "the strategy and the card");
    assert.deepEqual(db.take().map((q) => q.action), ["update"]);
    const stored = db.tables.sessions[0].messages as ChatMessage[];
    assert.equal(stored[1].scripts![0].title, "Fit check on the street");
    assert.equal(stored[1].plan!.days[0].title, "Film the fit check");
    assert.equal(stored.at(-1)!.scriptChange!.approved, 0);
  });

  test("all or nothing: one missing message changes none and saves nothing", async () => {
    const db = new FakeSupabase({ sessions: [{ ...row(analysis()), id: "sc2" }] }).install();
    await getSession("sc2");
    db.take();
    assert.equal(await updateMessages("sc2", [{ id: "s", patch: { content: "x" } }, { id: "nope", patch: { content: "y" } }]), null);
    assert.equal(db.take().length, 0);
    assert.equal((await getSession("sc2"))!.messages![1].content, STRATEGY);
  });

  test("the daily emails sending this plan take the new words for that day and drop its old guide; sent days stay", async () => {
    const before = proposal(analysis());
    const after = apply(before, "ca", 0);
    const guide = { goal: "Get it done", tasks: ["Open the app"] };
    const steps = latestPlan(before)!.steps;
    const db = new FakeSupabase({
      plan_emails: [
        { user_id: "u-follow", session_id: "sc1", company: "Stride", steps: steps.map((text) => ({ text, guide })), next_step: 0, time_zone: "Asia/Kolkata", send_hour: 8, status: "active", last_sent_on: null },
        { user_id: "u-sent", session_id: "sc1", company: "Stride", steps: steps.map((text) => ({ text, guide })), next_step: 1, time_zone: "Asia/Kolkata", send_hour: 8, status: "active", last_sent_on: null },
        { user_id: "u-other", session_id: "elsewhere", company: "Other", steps: steps.map((text) => ({ text, guide })), next_step: 0, time_zone: "Asia/Kolkata", send_hour: 8, status: "active", last_sent_on: null },
      ],
    }).install();
    await followPlanChange("u-follow", "sc1", before, after);
    await followPlanChange("u-sent", "sc1", before, after);
    await followPlanChange("u-other", "sc1", before, after);
    const stepsOf = (id: string) => db.tables.plan_emails.find((r) => r.user_id === id)!.steps as { text: string; guide: unknown }[];
    assert.equal(stepsOf("u-follow")[0].text, "Film a fit check Reel on your street at 7 am.");
    assert.equal(stepsOf("u-follow")[0].guide, null);
    assert.deepEqual(stepsOf("u-follow").slice(1).map((s) => s.text), steps.slice(1));
    assert.ok(stepsOf("u-follow").slice(1).every((s) => s.guide));
    assert.equal(stepsOf("u-sent")[0].text, steps[0], "day 1 was already sent");
    assert.equal(stepsOf("u-other")[0].text, steps[0], "another analysis's emails");
  });
});

describe("One day's line, and nothing else", () => {
  test("keeps the day's own way of writing, its closing stars and the line breaks", async () => {
    const { replaceDayLine } = await import("@/lib/plan-email/plan");
    assert.equal(replaceDayLine("## 7 DAYS\r\n**MON:** Old one.\r\n**TUE:** Old two.\r\n", "TUE", "New two."), "## 7 DAYS\r\n**MON:** Old one.\r\n**TUE:** New two.\r\n");
    assert.equal(replaceDayLine("## 7 DAYS\n- **Tuesday 29 Dec:** Old.\n- **Wednesday 30 Dec:** Keep.", "TUE", "New."), "## 7 DAYS\n- **Tuesday 29 Dec:** New.\n- **Wednesday 30 Dec:** Keep.");
    assert.equal(replaceDayLine("## 7 DAYS\n**TUE: Old.**\n**WED:** Keep.", "TUE", "New."), "## 7 DAYS\n**TUE: New.**\n**WED:** Keep.");
    assert.equal(replaceDayLine("## 7 DAYS\n**WED:** Keep.", "TUE", "New."), "## 7 DAYS\n**WED:** Keep.");
  });
});
