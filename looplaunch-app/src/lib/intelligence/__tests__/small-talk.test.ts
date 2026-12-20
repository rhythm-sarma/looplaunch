import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { isSmallTalk, smallTalkReply } from "../small-talk";

describe("Messages that aren't questions", () => {
  test("acknowledgements, thanks and greetings, in English and Hinglish, with any punctuation or emoji", () => {
    for (const text of ["ok", "OK!", "okk", "Okay.", "k", "thanks", "Thank you so much!", "thx", "👍", "🙏🙏", "cool", "got it", "sounds good", "ok thanks", "Theek hai", "haan", "accha", "hi", "Hi Loopy", "hello!", "yes", "nope", "...", "great, thanks"]) {
      assert.equal(isSmallTalk(text), true, text);
    }
  });

  test("anything that asks for something still goes to Loopy", () => {
    for (const text of ["ok so how do I start?", "Make the hooks punchier", "yes please write the script for Tuesday", "thanks, now write captions for day 2", "Which script should I film first?", "hi, what should I post today?", "no, I sell online only"]) {
      assert.equal(isSmallTalk(text), false, text);
    }
  });

  test("the reply fits the message and points to what to do on that tab", () => {
    assert.match(smallTalkReply("ok", "content"), /^Got it\. Pick a script/);
    assert.match(smallTalkReply("thanks!", "strategy"), /^Happy to help\. Tick a day/);
    assert.match(smallTalkReply("hey", "content", false), /^Hi! Slide to write your scripts/, "no script to pick yet");
    assert.ok(!/[—–]/.test(smallTalkReply("ok", "strategy")), "no dashes");
  });
});
