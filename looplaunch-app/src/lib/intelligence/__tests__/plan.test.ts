import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  autoPromptLabel,
  cleanPlan,
  cleanScripts,
  conversationTurns,
  historyFor,
  mindMapFromPlan,
  nextDayIndex,
  planDaysFrom,
  planFromMarkdown,
  scriptDayLabels,
  sectionContextFor,
  sectionThread,
  sevenDayPrompt,
  strategyAnswers,
} from "../plan";
import type { ChatMessage } from "../types";

// Shaped like a real 7-day strategy (src/lib/ai/prompts.ts asks for this layout).
const STRATEGY = `## 7 DAYS

**MON:** Rewrite your Instagram bio and pin three posts that explain the brand.
**TUE:** Film one Reel about where your fabric comes from, captions on.
**WED:** Add a short "Quality, honestly" block to your three best product pages.
**THU:** Ask ten recent buyers for a fit photo.
**FRI:** Post a carousel showing how one numbered batch is made.
**SAT:** Answer five buyer questions in stories.
**SUN:** Check saves and shares on every Reel and keep, fix or drop each idea.

## Positioning

You're not "eco". You're collectible: every batch is numbered and capped.

## STOP / START

**STOP:**
- Posting product shots with no story.
- Leading with "eco-friendly".

**START:**
- Numbering every batch.
- Filming the cutting table.

After this, keep going.

### What to track

**North Star:** Saves and shares per Reel.
**Kill signal:** Three Reels in a row that don't move it.

**Next step:** Want me to write the scripts?`;

let n = 0;
const msg = (role: "user" | "assistant", content: string, extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `m${++n}`,
  role,
  content,
  timestamp: "2026-12-09T10:00:00.000Z",
  ...extra,
});

describe("Reading a plan from the strategy's text", () => {
  const plan = planFromMarkdown(STRATEGY);

  test("keeps every day's line word for word, Monday first", () => {
    assert.equal(plan.days.length, 7);
    assert.equal(plan.days[0].day, "MON");
    assert.equal(plan.days[0].task, "Rewrite your Instagram bio and pin three posts that explain the brand.");
    assert.equal(plan.days[0].title, "Rewrite your Instagram bio", "a short title doesn't end on \"and\"");
    assert.equal(plan.source, "parsed");
  });

  test("titles each day by its main action, cut at a natural break, never mid-quote", () => {
    assert.deepEqual(
      plan.days.map((d) => d.title),
      ["Rewrite your Instagram bio", "Film one Reel", 'Add a short "Quality, honestly" block', "Ask ten recent buyers", "Post a carousel", "Answer five buyer questions", "Check saves and shares"]
    );
  });

  test("finds STOP and START, and ends a list at the paragraph after it", () => {
    assert.deepEqual(plan.stop, ["Posting product shots with no story.", 'Leading with "eco-friendly".']);
    assert.deepEqual(plan.start, ["Numbering every batch.", "Filming the cutting table."]);
  });

  test("finds the number to track and the kill signal", () => {
    assert.equal(plan.northStar?.metric, "Saves and shares per Reel.");
    assert.equal(plan.killSignal?.signal, "Three Reels in a row that don't move it.");
  });

  test("keeps the other headed sections, not the days, stop/start or tracking ones", () => {
    assert.deepEqual(
      plan.sections.map((s) => s.title),
      ["Positioning"]
    );
    assert.match(plan.sections[0].body, /collectible/);
  });

  test("doesn't take a sentence that starts with 'Start' as a START point", () => {
    const p = planFromMarkdown("**MON:** a\n**TUE:** b\n**WED:** c\n\nStart with your bio. Then post.\n\n**STOP:** Posting at random.");
    assert.deepEqual(p.start, []);
    assert.deepEqual(p.stop, ["Posting at random."]);
  });

  test("reads STOP and START written as labelled list items", () => {
    const p = planFromMarkdown("## STOP / START\n- **STOP:** Discount captions.\n- **START:** Batch numbers.");
    assert.deepEqual(p.stop, ["Discount captions."]);
    assert.deepEqual(p.start, ["Batch numbers."]);
  });
});

describe("Checking Loopy's plan", () => {
  const days = planDaysFrom(STRATEGY);

  test("keeps the strategy's own day lines and adds Loopy's details", () => {
    const plan = cleanPlan(
      {
        bigIdea: { line: "Every piece has a past life.", detail: "Make the fabric's origin the hero." },
        northStar: { metric: "Saves and shares per Reel", how: "Check three days after posting." },
        killSignal: { signal: "Three flat Reels in a row", action: "Change the hook style first." },
        days: [
          { n: 1, title: "Fix the first impression", minutes: 42, steps: ["Rewrite the bio", "Pin three posts"], why: "New visitors decide in seconds." },
          { n: 2, title: "Film the past-life Reel", minutes: 9000, steps: "not a list" },
        ],
        stop: ["Discount captions", 7],
        start: ["Numbered batches"],
        sections: [{ title: "Positioning", body: "Collectible, not eco." }, { title: "", body: "no title" }],
      },
      days
    );
    assert.ok(plan);
    assert.equal(plan.days.length, 7);
    assert.equal(plan.days[0].task, days[0].task);
    assert.equal(plan.days[0].title, "Fix the first impression");
    assert.equal(plan.days[0].minutes, 40, "rounded to 5 minutes");
    assert.equal(plan.days[1].minutes, undefined, "an impossible time is dropped");
    assert.deepEqual(plan.days[1].steps, []);
    assert.equal(plan.days[2].title, days[2].title, "a day Loopy left out keeps its short title");
    assert.deepEqual(plan.stop, ["Discount captions"]);
    assert.equal(plan.sections.length, 1);
    assert.equal(plan.source, "ai");
  });

  test("removes dashes Loopy slips in", () => {
    const plan = cleanPlan({ bigIdea: { line: "Rarity — not discounts" } }, days);
    assert.ok(!plan?.bigIdea?.line.includes("—"));
  });

  test("isn't a plan without days or without an object", () => {
    assert.equal(cleanPlan(null, days), null);
    assert.equal(cleanPlan({ stop: ["x"] }, []), null);
  });
});

describe("Checking Loopy's scripts", () => {
  test("keeps scripts with a title, hook and words, numbers them and ties them to real days", () => {
    const scripts = cleanScripts(
      {
        scripts: [
          { format: "YouTube Shorts", length: "About 30 seconds", title: "Is deadstock cheap?", hook: '"Stretch it."', say: "Line one.\nLine two.", film: "Stretch test\nRub test", day: 3 },
          { title: "No hook", say: "x" },
          { format: "reel", title: "Batch 07", hook: '"Once."', say: "Every batch has a number.", day: 12 },
        ],
      },
      7
    );
    assert.equal(scripts.length, 2);
    assert.deepEqual(
      scripts.map((s) => [s.id, s.format, s.day]),
      [
        ["s1", "Short", 3],
        ["s2", "Reel", undefined],
      ]
    );
    assert.equal(scripts[0].say, "Line one.\nLine two.", "keeps line breaks");
    assert.equal(scripts[1].length, "About 30 seconds", "a missing length gets a default");
  });
});

describe("Strategies and each tab's questions", () => {
  const prompt = msg("user", sevenDayPrompt("Thread & Tonic"));
  const strategy = msg("assistant", STRATEGY);
  const q1 = msg("user", "How do I write a better bio?");
  const a1 = msg("assistant", "Lead with the batch number.");
  const q2 = msg("user", "Make script 2 shorter", { section: "content" });
  const a2 = msg("assistant", "Here's a 15 second version.", { section: "content" });
  const q3 = msg("user", "What's the main branch about?", { section: "mindmap" });
  const messages = [prompt, strategy, q1, a1, q2, a2, q3];

  test("knows the built-in prompts", () => {
    assert.equal(autoPromptLabel(prompt.content), "7-day strategy");
    assert.equal(autoPromptLabel("How do I post?"), null);
  });

  test("finds the strategy answers, and skips one still arriving", () => {
    assert.deepEqual(
      strategyAnswers(messages).map((s) => [s.message.id, s.label]),
      [[strategy.id, "7-day strategy"]]
    );
    assert.deepEqual(strategyAnswers(messages, strategy.id), []);
  });

  test("falls back to the newest answer with a day plan in older analyses", () => {
    const old = [msg("user", "Give me a plan"), msg("assistant", STRATEGY)];
    assert.equal(strategyAnswers(old)[0].label, "strategy");
  });

  test("splits the questions by tab; untagged ones belong to Strategy; an unanswered one waits", () => {
    assert.deepEqual(
      sectionThread(messages, "strategy").map((t) => [t.question?.id, t.answer?.id]),
      [[q1.id, a1.id]]
    );
    assert.deepEqual(
      sectionThread(messages, "content").map((t) => [t.question?.id, t.answer?.id]),
      [[q2.id, a2.id]]
    );
    assert.deepEqual(
      sectionThread(messages, "mindmap").map((t) => [t.question?.id, t.answer?.id]),
      [[q3.id, undefined]]
    );
    assert.ok(!conversationTurns(messages).turns.some((t) => t.answer?.id === strategy.id));
  });

  test("a tab's history keeps the strategy and its own thread only", () => {
    assert.deepEqual(
      historyFor(messages, "content").map((m) => m.id),
      [prompt.id, strategy.id, q2.id, a2.id]
    );
  });
});

describe("The retired 14-day strategy", () => {
  const RETIRED = "Build a comprehensive 14-Day marketing and growth strategy for Thread & Tonic. Cover positioning.";
  const messages = [
    msg("user", sevenDayPrompt("Thread & Tonic")),
    msg("assistant", STRATEGY),
    msg("user", RETIRED),
    msg("assistant", STRATEGY.replace("Rewrite", "Fourteen")),
    msg("user", "What should I post today?"),
    msg("assistant", "A carousel."),
  ];

  test("isn't a strategy the tabs show, and isn't a question in any thread", () => {
    assert.equal(autoPromptLabel(RETIRED), null);
    assert.deepEqual(strategyAnswers(messages).map((s) => s.label), ["7-day strategy"]);
    assert.deepEqual(
      sectionThread(messages, "strategy").map((t) => t.question?.content),
      ["What should I post today?"]
    );
  });

  test("an older analysis never falls back to it", () => {
    const old = [msg("user", "Give me a plan"), msg("assistant", STRATEGY), msg("user", RETIRED), msg("assistant", STRATEGY)];
    assert.equal(strategyAnswers(old)[0].message.id, old[1].id);
  });
});

describe("Script days", () => {
  test("a day with one script reads as the weekday; two on one day read as a pair", () => {
    const plan = planFromMarkdown(STRATEGY);
    const scripts = cleanScripts(
      {
        scripts: [
          { title: "A", hook: "h", say: "s", day: 2 },
          { title: "B", hook: "h", say: "s", day: 2 },
          { title: "C", hook: "h", say: "s", day: 4 },
          { title: "D", hook: "h", say: "s" },
        ],
      },
      7
    );
    assert.deepEqual(scriptDayLabels(scripts, plan), { s1: "Tuesday, video 1 of 2", s2: "Tuesday, video 2 of 2", s3: "Thursday" });
  });
});

describe("The plan as a mind map and as context for Loopy", () => {
  const strategy = msg("assistant", STRATEGY, {
    doneDays: [0],
    scripts: cleanScripts({ scripts: [{ title: "Batch 07", hook: '"Once."', say: "Every batch has a number.", day: 5 }] }, 7),
  });
  const plan = planFromMarkdown(STRATEGY);

  test("branches for the days, stop, start, sections, scripts and tracking, each day linked", () => {
    const map = mindMapFromPlan(plan, strategy.scripts, "Thread & Tonic");
    assert.deepEqual(
      map.branches.map((b) => b.label),
      ["Your 7 days", "Stop", "Start", "The strategy", "Scripts", "What to track"]
    );
    assert.deepEqual(map.branches[0].leaves[2].link, { tab: "strategy", day: 2 });
    assert.deepEqual(map.branches[4].leaves[0].link, { tab: "content", script: "s1" });
  });

  test("the next day skips the ones ticked off", () => {
    assert.equal(nextDayIndex(plan, [0, 1]), 2);
    assert.equal(nextDayIndex(plan, [0, 1, 2, 3, 4, 5, 6]), -1);
  });

  test("tells Loopy which tab the question came from and what's on it", () => {
    assert.match(sectionContextFor("strategy", strategy, "7-day strategy"), /Strategy tab[\s\S]*Mon \(done\)/);
    assert.match(sectionContextFor("content", strategy, "7-day strategy"), /"Batch 07" \(Reel, about 30 seconds, day 5\)/);
    assert.match(sectionContextFor("research", undefined), /what their buyers ask Google/);
  });
});
