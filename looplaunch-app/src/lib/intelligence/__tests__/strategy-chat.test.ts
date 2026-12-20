import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { contentRedirectReply, isContentPointer, isContentQuestion, isScriptSetRequest, strategySuggestions } from "../strategy-chat";

const CLOTHES = "Fashion & Apparel. Upcycled jackets, denim, shorts and co-ord sets";

describe("Content questions asked in the Strategy chat", () => {
  test("anything about reels, videos, scripts, captions, posts or stories belongs to Content", () => {
    for (const text of [
      "give me 5 reel ideas",
      "Reel kaise banau?",
      "write captions for my jacket photos",
      "which hashtags work for us?",
      "what should I post tomorrow?",
      "I don't know what to post",
      "kya post karu aaj",
      "how often should I post?",
      "should I post daily?",
      "best time to post on instagram",
      "make the hook stronger",
      "what should I put on my Instagram stories?",
      "Can you write a script for Tuesday?",
      "generate a script for a video",
      "how do I go viral",
      "content ideas for Diwali",
      "Which video should I make first?",
      "make a carousel about upcycling",
      "how many shorts should I make a week?",
      "How long should my YouTube Shorts be?",
      "Buyers ask Google: \"What are the 7 Rs of sustainable fashion?\". How should we answer this in our content and on our website? Give me a ready-to-post answer.",
      // Loopy's own old suggestions
      "Generate scripts for the recommended Reels and Shorts",
      "How do I film Tuesday's process Reel using just my phone and factory scraps?",
      "What metrics should we check on Instagram Insights after posting these three videos?",
      "How do we feature our offline store visitors in our 7 Rs content?",
      "What specific criteria should I use to decide if a post looks too much like a 'faceless catalogue'?",
      "What specific workflow automations should we film first for Instagram?",
      "How should we structure our Monday batch-recording session for these scripts?",
    ]) {
      assert.equal(isContentQuestion(text), true, text);
    }
  });

  test("strategy questions are never turned away", () => {
    for (const text of [
      "How can Doodlage win customers from Sage By Mala? Give me 3 specific moves for this week.",
      "How should we update our website homepage to highlight this direct comparison?",
      "What kind of DM automation can we set up to catch shoppers comparing us to other brands?",
      "How do we pick a specific vertical niche for Kuaster?",
      "How do we structure our pricing page to attract SMBs without cheapening our brand?",
      "What exact lines should I put in my Instagram bio to stand out to budget buyers?",
      "What metrics should we track on Day 7?",
      "can you tell me about this market",
      "Should we run video ads or search ads first?",
      "Should I sell on Instagram or on Myntra?",
      "Why am I posting every day but getting no sales?",
      // Words that only look like content
      "How do we reel in more customers before Diwali?",
      "Is our brand story clear enough?",
      "What should our post-purchase follow-up say?",
      "What should change post Diwali?",
      "Is my website content clear to a first-time visitor?",
      "Give me a sales script for walk-in customers",
      "What should I say on a sales call? Give me a script.",
      "How do I win back people who engage with our posts but never buy?",
      // The question is about price; the reels are only background
      "We charge ₹3,375. My competitor posts reels every day and charges ₹1,999. Should I drop my price?",
    ]) {
      assert.equal(isContentQuestion(text), false, text);
    }
  });

  test("what the business sells isn't content: shorts for a clothing brand, reels for an agency", () => {
    assert.equal(isContentQuestion("How should I price my shorts?", CLOTHES), false);
    assert.equal(isContentQuestion("How should I price my shorts?", "Accounting software"), true);
    assert.equal(isContentQuestion("How long should my YouTube Shorts be?", CLOTHES), true, "still videos");
    assert.equal(isContentQuestion("What should I charge for a reels package?", "Instagram reels for D2C brands"), false);
    assert.equal(isContentQuestion("Write a caption for my reel", "Instagram reels for D2C brands"), true);
  });

  test("a question about a day is judged by their words, not by the day's title", () => {
    assert.equal(isContentQuestion("About Tuesday (Film scrap reel): I'm closed on Tuesday, can I move it?"), false);
    assert.equal(isContentQuestion("About Tuesday (Film scrap reel): what should the reel say?"), true);
  });

  test("the reply names what they asked for and points to the Content section, with no dashes or emoji", () => {
    assert.equal(contentRedirectReply("give me 5 reel ideas"), "This page is only for your strategy. You can ask me about reels in the Content section.");
    assert.match(contentRedirectReply("write captions for my reels"), /about captions in the Content section/);
    assert.match(contentRedirectReply("what should I post tomorrow?"), /about posts in the Content section/);
    assert.match(contentRedirectReply("how do I go viral"), /about your content in the Content section/);
    assert.match(contentRedirectReply("write scripts for the reels", { hasScripts: true }), /Your scripts are in the Content section/);
    assert.match(contentRedirectReply("write scripts for the reels"), /Scripts are written in the Content section: slide/);
    const all = ["go viral", "write a script", "reels?"].flatMap((q) => [contentRedirectReply(q), contentRedirectReply(q, { hasScripts: true })]).join(" ");
    assert.ok(!/[—–]|\p{Extended_Pictographic}/u.test(all));
  });

  test("Loopy's own short pointer counts as one; a real answer that mentions the tab doesn't", () => {
    assert.equal(isContentPointer("You can ask me about reels in the Content section."), true);
    assert.equal(isContentPointer("Raise the price to ₹3,500 first."), false);
    assert.equal(isContentPointer(`${"Your buyers compare you with Sage By Mala on price. ".repeat(8)}The videos for this are on the Content tab.`), false);
  });

  test("a set of scripts is the slider's job; one script like a video isn't", () => {
    assert.equal(isScriptSetRequest("Write my scripts"), true);
    assert.equal(isScriptSetRequest("Generate scripts for the recommended Reels and Shorts"), true);
    assert.equal(isScriptSetRequest("Write a reel script for Doodlage inspired by this video"), false);
    assert.equal(isScriptSetRequest("How should we film these scripts?"), false);
  });
});

describe("Suggestions under the Strategy chat", () => {
  test("a new chat starts with the big decisions", () => {
    assert.deepEqual(strategySuggestions([], []), ["How do I beat my biggest competitor?", "Which buyers should I go after first?", "Is my price right for these buyers?"]);
  });

  test("no content suggestions, and nothing as small as what to do today", () => {
    const shown = strategySuggestions(
      ["Generate scripts for the recommended Reels and Shorts", "What should I do first today?", "How do I prepare for Tuesday's store visit?", "What metrics should we track on Day 7?", "What should we do next?", "How do we pick a specific vertical niche for Kuaster?"],
      []
    );
    assert.deepEqual(shown, ["How do we pick a specific vertical niche for Kuaster?", "How do I beat my biggest competitor?", "Is my price right for these buyers?"]);
  });

  test("decisions, not jobs to get done", () => {
    const jobs = [
      "Can you rewrite our website headline for a specific niche?",
      "What exact lines should I put in my Instagram bio to stand out to budget buyers?",
      "How do I set up automated DM keyword triggers for incoming leads?",
      "Give me 3 more high-converting angles for small business owners",
    ];
    const decisions = ["How do I price my thrift items for Gen Z buyers?", "How do we fix website conversion friction for mobile-first Gen Z shoppers?"];
    assert.deepEqual(strategySuggestions([...jobs, ...decisions], []).slice(0, 2), decisions);
    for (const job of jobs) assert.equal(isContentQuestion(job), false, `${job} can still be asked here`);
  });

  test("never one they've asked, in any wording the topic catches", () => {
    const shown = strategySuggestions(["How do I beat my biggest competitor?"], ["how do i beat my biggest competitor", "Is ₹3,375 too much to charge?"]);
    assert.deepEqual(shown, ["Which buyers should I go after first?", "What could make this plan fail?", "Where should I spend a small budget first?"]);
  });

  test("every starter passes the chat's own rules, so no suggestion leads to a redirect", () => {
    const all = strategySuggestions([], [], 20);
    assert.equal(all.length, 7);
    for (const q of all) {
      assert.equal(isContentQuestion(q), false, q);
      assert.ok(q.length <= 46, `${q} fits a phone`);
    }
  });
});
