import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  autoPromptLabel,
  chatScripts,
  cleanPlan,
  cleanScripts,
  conversationTurns,
  followUpToDelete,
  historyFor,
  isScriptSet,
  mindMapFromPlan,
  nextDayIndex,
  planDaysFrom,
  planFromMarkdown,
  planOf,
  putBack,
  scriptDayLabels,
  scriptText,
  sectionContextFor,
  sectionThread,
  sevenDayPrompt,
  cleanStatus,
  statusCounts,
  statusOf,
  statusSummary,
  strategyAnswers,
  withStatus,
} from "../plan";
import { contentWeeks } from "../content-weeks";
import { CONTENT_REDIRECT, isScriptRequest, strategySuggestions } from "../strategy-chat";
import type { ChatMessage, VideoScript } from "../types";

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

  test("a long opening is split at a comma or between words, never inside one, and loses nothing", () => {
    const days = "\n\n## 7 DAYS\n**MON:** a\n**TUE:** b\n**WED:** c";
    const long = "Since your biggest headache is knowing what to post and your goal is more followers, we are going to remove the guesswork entirely by building a repeatable video system for your shop on Instagram.";
    const p = planFromMarkdown(long + days);
    assert.equal(p.bigIdea?.line, "Since your biggest headache is knowing what to post and your goal is more followers,");
    assert.equal(`${p.bigIdea?.line} ${p.bigIdea?.detail}`, long);

    const unbroken = "word ".repeat(60).trim();
    const q = planFromMarkdown(unbroken + days);
    assert.match(q.bigIdea?.line ?? "", /^(word )+word$/);
    assert.equal(`${q.bigIdea?.line} ${q.bigIdea?.detail}`, unbroken);
  });

  test("a very long detail stops at the end of a sentence", () => {
    const p = planFromMarkdown(`Show the work behind every piece. ${"Film how each jacket is cut and sewn in your own studio. ".repeat(12)}\n\n## 7 DAYS\n**MON:** a\n**TUE:** b\n**WED:** c`);
    assert.equal(p.bigIdea?.line, "Show the work behind every piece.");
    assert.match(p.bigIdea?.detail ?? "", /studio\.$/);
    assert.ok((p.bigIdea?.detail?.length ?? 0) <= 400);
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
      scripts.map((s) => [s.id, s.day]),
      [
        ["s1", 3],
        ["s2", undefined],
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

  test("splits the questions by tab; untagged and Mind map ones belong to Strategy; an unanswered one waits", () => {
    assert.deepEqual(
      sectionThread(messages, "strategy").map((t) => [t.question?.id, t.answer?.id]),
      [
        [q1.id, a1.id],
        [q3.id, undefined],
      ]
    );
    assert.deepEqual(
      sectionThread(messages, "content").map((t) => [t.question?.id, t.answer?.id]),
      [[q2.id, a2.id]]
    );
    assert.ok(!conversationTurns(messages).turns.some((t) => t.answer?.id === strategy.id));
  });

  test("old Research questions are listed where they'd be asked now", () => {
    const strategyQ = msg("user", "Where is the gap my competitors leave?", { section: "research" });
    const contentQ = msg("user", "Buyers ask Google: \"Is it washable?\". Give me a ready-to-post answer.", { section: "research" });
    const old = [...messages, strategyQ, msg("assistant", "Price.", { section: "research" }), contentQ, msg("assistant", "Post this.", { section: "research" })];
    assert.equal(sectionThread(old, "strategy").at(-1)?.question?.id, strategyQ.id);
    assert.equal(sectionThread(old, "content").at(-1)?.question?.id, contentQ.id);
    assert.equal(sectionThread(old, "content").at(-1)?.answer?.content, "Post this.");
  });

  test("a question Loopy only sent to the Content section isn't part of the conversation", () => {
    const asked = msg("user", "give me 5 reel ideas", { section: "strategy" });
    const sent = msg("assistant", "You can ask me about reels in the Content section.", { section: "strategy", queryIntent: CONTENT_REDIRECT });
    const withRedirect = [...messages, asked, sent];
    assert.equal(sectionThread(withRedirect, "strategy").at(-1)?.answer?.id, sent.id, "still shown");
    assert.deepEqual(historyFor(withRedirect, "strategy"), historyFor(messages, "strategy"));
  });

  test("a tab's history keeps the strategy and its own thread only", () => {
    assert.deepEqual(
      historyFor(messages, "content").map((m) => m.id),
      [prompt.id, strategy.id, q2.id, a2.id]
    );
  });
});

describe("Deleting a question", () => {
  const prompt = msg("user", sevenDayPrompt("Thread & Tonic"));
  const strategy = msg("assistant", STRATEGY, { doneDays: [0, 2], scripts: [] });
  const q1 = msg("user", "Is my price right for these buyers?", { section: "strategy" });
  const a1 = msg("assistant", "Mostly yes.", { section: "strategy", followUpQuestions: ["Which buyers should I go after first?"] });
  const q2 = msg("user", "Give me 3 caption ideas", { section: "content" });
  const a2 = msg("assistant", "Here are three.", { section: "content" });
  const q3 = msg("user", "What reels should I post?", { section: "strategy" });
  const sent = msg("assistant", "You can ask me about reels in the Content section.", { section: "strategy", queryIntent: CONTENT_REDIRECT });
  const messages = [prompt, strategy, q1, a1, q2, a2, q3, sent];
  const after = (ids: string[] | null) => messages.filter((m) => !ids?.includes(m.id));

  test("a question goes with Loopy's answer, by either id", () => {
    assert.deepEqual(followUpToDelete(messages, q1.id), [q1.id, a1.id]);
    assert.deepEqual(followUpToDelete(messages, a1.id), [q1.id, a1.id]);
    assert.deepEqual(followUpToDelete(messages, q2.id), [q2.id, a2.id]);
  });

  test("a question Loopy sent to the Content section goes with that reply", () => {
    assert.deepEqual(followUpToDelete(messages, q3.id), [q3.id, sent.id]);
  });

  test("a question without an answer goes alone", () => {
    const unanswered = msg("user", "And the week after?", { section: "strategy" });
    assert.deepEqual(followUpToDelete([...messages, unanswered], unanswered.id), [unanswered.id]);
  });

  test("an answer saved without its question goes alone; its question's delete takes it too", () => {
    const lone = msg("assistant", "An older note.", { section: "strategy" });
    const old = [prompt, strategy, q1, a1, lone, q2, a2];
    assert.deepEqual(followUpToDelete(old, lone.id), [lone.id]);
    // Left behind, it would follow the 7-day prompt and be read as a second strategy
    assert.deepEqual(followUpToDelete(old, q1.id), [q1.id, a1.id, lone.id]);
    assert.deepEqual(
      strategyAnswers(old.filter((m) => m.id !== q1.id && m.id !== a1.id)).map((s) => s.message.id),
      [strategy.id, lone.id],
      "why the lone answer has to go with it"
    );
  });

  test("never the strategy, the prompt that asked for it, or anything not in the conversation", () => {
    assert.equal(followUpToDelete(messages, strategy.id), null);
    assert.equal(followUpToDelete(messages, prompt.id), null);
    assert.equal(followUpToDelete(messages, "nope"), null);
    const retry = [prompt, strategy, q1, a1, msg("user", sevenDayPrompt("Thread & Tonic")), msg("assistant", STRATEGY)];
    assert.equal(followUpToDelete(retry, retry[5].id), null, "a second strategy is still a strategy");
  });

  test("refuses a delete that would turn an answer left behind into a strategy", () => {
    // An older analysis: the 7-day prompt never got its answer, and the strategy came from a question
    const unanswered = msg("user", sevenDayPrompt("Thread & Tonic"));
    const asked = msg("user", "Give me a plan");
    const first = msg("assistant", "Let me look at your buyers first.");
    const plan = msg("assistant", STRATEGY);
    const note = msg("assistant", "One more thing.");
    const old = [unanswered, asked, first, plan, note];
    assert.deepEqual(strategyAnswers(old).map((s) => s.message.id), [plan.id]);
    assert.equal(followUpToDelete(old, asked.id), null);
    assert.deepEqual(followUpToDelete(old, note.id), [note.id]);
  });

  test("the rest stays as it was: other turns, the strategy's ticked days and scripts", () => {
    const left = after(followUpToDelete(messages, q1.id));
    assert.deepEqual(left.map((m) => m.id), [prompt.id, strategy.id, q2.id, a2.id, q3.id, sent.id]);
    assert.equal(left[1], strategy, "the same message, untouched");
    assert.deepEqual(left[1].doneDays, [0, 2]);
  });

  test("Loopy's context and the suggestions forget it", () => {
    const left = after(followUpToDelete(messages, q1.id));
    assert.ok(!historyFor(left, "strategy").some((m) => m.id === q1.id || m.id === a1.id));
    const asked = (list: ChatMessage[]) => sectionThread(list, "strategy").flatMap((t) => (t.question ? [t.question.content] : []));
    assert.ok(!strategySuggestions([], asked(messages)).includes(q1.content));
    assert.ok(strategySuggestions([], asked(left)).includes(q1.content), "it can be suggested again");
  });

  test("a next week's plan leaves the download, its scripts stay with their own question", () => {
    const ask = "Give me next week's plan";
    const days = planDaysFrom(STRATEGY);
    const script: VideoScript = { id: "s1", length: "About 30 seconds", title: "Walk closer", hook: "Stop zooming.", openingShot: "", say: "Walk closer.", film: "", onScreenText: "", cta: "Try it", day: 2 };
    const weekQc = msg("user", ask, { section: "content" });
    const weekAc = msg("assistant", "Here is 1 new script for week 2.", { section: "content", queryIntent: "next_week", scripts: [script], week: { n: 2, strategyId: strategy.id } });
    const weekQs = msg("user", ask, { section: "strategy" });
    const weekAs = msg("assistant", "Here's week 2, day by day.", { section: "strategy", queryIntent: "next_week", week: { n: 2, strategyId: strategy.id, days } });
    const all = [...messages, weekQc, weekAc, weekQs, weekAs];
    assert.equal(contentWeeks(all, strategy)[1].days.length, 7);

    const ids = followUpToDelete(all, weekQs.id);
    assert.deepEqual(ids, [weekQs.id, weekAs.id]);
    const left = all.filter((m) => !ids!.includes(m.id));
    const weeks = contentWeeks(left, strategy);
    assert.equal(weeks.length, 2, "week 2's scripts are still asked for on Content");
    assert.deepEqual(weeks[1].days, [], "its plan is gone");
    assert.deepEqual(weeks[1].from, [weekAc.id]);

    const both = left.filter((m) => !followUpToDelete(left, weekQc.id)!.includes(m.id));
    assert.equal(contentWeeks(both, strategy).length, 1);
  });

  test("put back where they were when the server says no, with anything new kept", () => {
    const ids = followUpToDelete(messages, q2.id)!;
    const newQ = msg("user", "One more?", { section: "strategy" });
    const now = [...after(ids), newQ];
    assert.deepEqual(
      putBack(now, messages, ids).map((m) => m.id),
      [...messages.map((m) => m.id), newQ.id]
    );
    assert.deepEqual(putBack(messages, messages, ids), messages, "nothing doubled");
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

  test("the demo's shape: strategy and stop/start on the left, the days and content on the right", () => {
    const map = mindMapFromPlan(plan, strategy.scripts, "Thread & Tonic", strategy.doneDays);
    assert.deepEqual(
      map.branches.map((b) => [b.side, b.label]),
      [
        ["left", "Strategy"],
        ["left", "Stop / Start"],
        ["right", "7-day plan"],
        ["right", "Content"],
      ]
    );
    assert.deepEqual(
      map.branches[1].leaves.map((l) => l.label),
      ["Stop", "Start", "Track and adjust"]
    );
    const days = map.branches[2].leaves;
    assert.equal(days[0].label, "Mon · Rewrite your Instagram bio");
    assert.deepEqual(days[2].link, { tab: "strategy", day: 2 });
    // A day ticked off on the Strategy tab is ticked on the map
    assert.deepEqual(days.map((d) => d.done), [true, false, false, false, false, false, false]);
    // …and the first one left is the one to do next
    assert.deepEqual(days.map((d) => d.next), [false, true, false, false, false, false, false]);
    assert.deepEqual(map.branches.map((b) => b.kind), ["strategy", "rules", "days", "content"]);
    assert.match(map.branches[2].detail ?? "", /1 of 7 done/);
    assert.deepEqual(map.branches[3].leaves[0].link, { tab: "content", script: "s1" });
  });

  test("before the scripts, the Content branch points to where they're written", () => {
    const map = mindMapFromPlan(plan, [], "Thread & Tonic");
    assert.deepEqual(map.branches.at(-1)?.leaves.map((l) => l.link), [{ tab: "content" }]);
  });

  test("the next day skips the ones ticked off", () => {
    assert.equal(nextDayIndex(plan, [0, 1]), 2);
    assert.equal(nextDayIndex(plan, [0, 1, 2, 3, 4, 5, 6]), -1);
  });

  test("tells Loopy which tab the question came from and what's on it", () => {
    assert.match(sectionContextFor("strategy", strategy, "7-day strategy"), /Strategy tab[\s\S]*Mon \(done\)/);
    // The Content tab's scripts are the only ones, on every tab
    assert.match(sectionContextFor("strategy", strategy, "7-day strategy"), /on the Content tab[\s\S]*"Batch 07" \(Reel, Friday, to film\)/);
    assert.match(sectionContextFor("strategy", msg("assistant", STRATEGY), "7-day strategy"), /No scripts are written yet[\s\S]*"Write my scripts" slider on the Content tab/);
    // Content questions asked there are sent to the Content section, and its follow-ups are strategy only
    assert.match(sectionContextFor("strategy", strategy, "7-day strategy"), /You can ask me about that in the Content section\.[\s\S]*Never about content/);
    // Before the scripts, the Content tab still answers about content, knowing the plan
    assert.match(sectionContextFor("content", msg("assistant", STRATEGY), "7-day strategy"), /Content tab[\s\S]*Anything else about content[\s\S]*The days:/);
    assert.match(sectionContextFor("content", strategy, "7-day strategy"), /"Batch 07" \(Reel, about 30 seconds, day 5, to film\)/);
  });
});

describe("Only Reels on the Content tab", () => {
  // Scripts saved before 2026-12-19 still hold the format Loopy gave them
  const saved = cleanScripts({ scripts: [{ title: "Fit check", hook: "Real buyers.", say: "Ten photos.", day: 4 }] }, 7).map((s) => ({ ...s, format: "Short" }) as VideoScript);
  const strategy = msg("assistant", STRATEGY, { scripts: saved });

  test("a script saved as a Short shows as a Reel, words unchanged", () => {
    assert.match(scriptText(saved[0]), /^Fit check \(Reel, about 30 seconds\)\nHook \(first 3 seconds\): Real buyers\./);
    assert.match(mindMapFromPlan(planFromMarkdown(STRATEGY), saved, "Thread & Tonic").branches.at(-1)!.leaves[0].meta ?? "", /^Reel · /);
    assert.match(sectionContextFor("strategy", strategy), /"Fit check" \(Reel, /);
  });

  test("Loopy is told so on the Content tab, with and without scripts, and not on Strategy", () => {
    const rule = /never suggest YouTube Shorts or TikToks/;
    assert.match(sectionContextFor("content", strategy), rule);
    assert.match(sectionContextFor("content", msg("assistant", STRATEGY)), rule);
    assert.doesNotMatch(sectionContextFor("strategy", strategy), rule);
  });
});

describe("The Content checklist", () => {
  const base = cleanScripts(
    {
      scripts: [
        { title: "Batch 07", hook: "Once.", say: "Every batch has a number.", day: 2 },
        { title: "Fit check", hook: "Real buyers.", say: "Ten photos.", day: 4 },
        { title: "How it's made", hook: "One batch.", say: "Start to end.", day: 5 },
      ],
    },
    7
  );

  test("a new script is to film; a status is saved on the script, and 'to film' clears it", () => {
    assert.equal(statusOf(base[0]), "todo");
    const posted = withStatus(base[0], "posted");
    assert.equal(posted.status, "posted");
    assert.equal(posted.title, "Batch 07");
    assert.equal("status" in withStatus(posted, "todo"), false);
  });

  test("only the four statuses are accepted", () => {
    assert.equal(cleanStatus("editing"), "editing");
    assert.equal(cleanStatus("done"), null);
    assert.equal(cleanStatus(undefined), null);
  });

  test("counts and a summary, furthest along first", () => {
    const scripts = [withStatus(base[0], "posted"), withStatus(base[1], "ready"), base[2]];
    assert.deepEqual(statusCounts(scripts), { todo: 1, editing: 0, ready: 1, posted: 1 });
    assert.equal(statusSummary(scripts), "1 posted, 1 ready to post, 1 to film");
  });

  test("the mind map and Loopy see the same progress", () => {
    const plan = planFromMarkdown(STRATEGY);
    const scripts = [withStatus(base[0], "posted"), withStatus(base[1], "editing"), base[2]];
    const content = mindMapFromPlan(plan, scripts, "Thread & Tonic").branches.at(-1)!;
    assert.deepEqual(content.leaves.map((l) => l.done), [true, false, false]);
    assert.match(content.leaves[1].meta ?? "", /Thursday · Editing$/);
    assert.match(content.detail ?? "", /1 posted, 1 editing, 1 to film\.$/);
    const strategy = msg("assistant", STRATEGY, { scripts });
    assert.match(sectionContextFor("content", strategy, "7-day strategy"), /"Batch 07" \(Reel, about 30 seconds, day 2, posted\)/);
    assert.match(sectionContextFor("strategy", strategy, "7-day strategy"), /"Fit check" \(Reel, Thursday, editing\)/);
  });
});

describe("One set of scripts", () => {
  test("a request to write scripts, not a question about them", () => {
    for (const q of ["Write the scripts for these reels", "can you give me a script for Tuesday?", "scripts chahiye", "Make the scripts shorter", "What scripts can you write for us?"]) {
      assert.ok(isScriptRequest(q), q);
    }
    for (const q of ["How should we structure our Monday batch-recording session for these scripts?", "Which script should I film first?", "What do I do with the script on Tuesday?", "Make the hooks punchier"]) {
      assert.ok(!isScriptRequest(q), q);
    }
  });

  const CHAT_SCRIPTS = `Here are the ready-to-record scripts.

### Script 1: The Zero-Friction Setup

• **Idea**: Show how fast a new device starts up.
• **Opening shot (0-3s)**: Close-up of opening a phone box.
• **What to say**: Unboxing a new phone used to mean spending your Sunday on it.
• **On-screen text**: 1 tap setup.
• **What to film**: Macro shots of unboxing.
• **Call to action**: Tap the link in our bio.`;

  test("knows a set of scripts written in chat, and hands it to the Content tab's writer", () => {
    assert.ok(isScriptSet(CHAT_SCRIPTS));
    assert.ok(!isScriptSet(STRATEGY));
    const messages = [msg("user", sevenDayPrompt("Apple")), msg("assistant", STRATEGY), msg("user", "ok"), msg("assistant", CHAT_SCRIPTS)];
    assert.match(chatScripts(messages), /Script 1: The Zero-Friction Setup/);
    assert.equal(chatScripts(messages.slice(0, 2)), "");
  });
});

describe("Stars in saved plans", () => {
  test("a plan saved with a stray markdown star reads cleanly", () => {
    const plan = cleanPlan({ bigIdea: { line: "Show proof." } }, planDaysFrom(STRATEGY));
    assert.ok(plan);
    plan.days[0].task = 'Change it to an outcome (e.g., "We build agents."*).';
    const shown = planOf(msg("assistant", STRATEGY, { plan }));
    assert.equal(shown.days[0].task, 'Change it to an outcome (e.g., "We build agents.").');
  });

  test("a day line that closes an italic against punctuation loses the star", () => {
    const days = planDaysFrom('## 7 DAYS\n\n**MON** — Change your headline (e.g., *"We build agents."*).\n**TUE:** Post.\n**WED:** Post.');
    assert.equal(days[0].task, 'Change your headline (e.g., "We build agents.").');
  });
});
