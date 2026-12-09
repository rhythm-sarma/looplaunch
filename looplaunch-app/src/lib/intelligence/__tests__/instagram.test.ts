import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CAPTION_LIMIT, PROFILE_PARTS, VISIBLE_CHARS, captionText, cleanCaption, cleanHookOptions, cleanProfileScore } from "../instagram";
import { cleanScripts } from "../plan";

describe("Captions follow Instagram's rules, whatever Loopy writes", () => {
  test("a first line too long for the '... more' cut moves its overflow into the body", () => {
    const long = "Every batch is numbered and when the fabric runs out the batch closes for good, so this hoodie will never come back in this colour again";
    const c = cleanCaption({ firstLine: long, body: "Made from deadstock fleece.", ask: "Comment BATCH and I'll send the waitlist.", hashtags: ["#streetwear"] })!;
    assert.ok(c.firstLine.length <= VISIBLE_CHARS, `${c.firstLine.length} characters`);
    assert.match(c.body, /^\S[\s\S]*\n\nMade from deadstock fleece\.$/, "the rest of the line opens the body");
  });

  test("links go (captions aren't clickable), never a greeting or hashtag first", () => {
    const c = cleanCaption({ firstLine: "Hey guys! #new Batch 07 is the last of this fleece.", body: "Shop at https://threadandtonic.in/shop today.\nOr Amazon.in.", ask: "Tap www.example.com to buy", hashtags: [] })!;
    assert.equal(c.firstLine, "Batch 07 is the last of this fleece.");
    assert.ok(!/https?:|www\./.test(captionText(c)));
    assert.match(c.body, /Amazon\.in/, "a shop name stays");
    assert.match(c.body, /^Shop at the link in bio today\./, "the sentence still reads");
    assert.equal(c.ask, "Tap the link in bio to buy");
  });

  test("up to five real hashtags, without #viral and friends", () => {
    const c = cleanCaption({ firstLine: "Batch 07.", body: "", ask: "Save it.", hashtags: ["#viral", "deadstock fashion", "#Streetwear", "#streetwear", "#fyp", "#a", "#bengaluru", "#slowfashion", "#upcycled", "#sixth"] })!;
    assert.deepEqual(c.hashtags, ["#deadstockfashion", "#Streetwear", "#streetwear", "#bengaluru", "#slowfashion"]);
  });

  test("never over Instagram's 2,200 characters, and nothing without a first line", () => {
    const c = cleanCaption({ firstLine: "Batch 07.", body: "word ".repeat(600), ask: "Save it.", hashtags: ["#streetwear"] })!;
    assert.ok(captionText(c).length <= CAPTION_LIMIT);
    assert.equal(cleanCaption({ body: "x" }), undefined);
  });

  test("new scripts keep the caption they came with", () => {
    const [s] = cleanScripts({ scripts: [{ title: "Batch 07", hook: '"Once."', say: "Every batch has a number.", caption: { firstLine: "There will only ever be one Batch 07.", body: "Numbered and capped.", ask: "Comment 07", hashtags: ["#streetwear"] } }] }, 7);
    assert.equal(s.caption?.firstLine, "There will only ever be one Batch 07.");
  });
});

describe("The hook lab", () => {
  test("keeps up to five openings that have a spoken line", () => {
    const options = cleanHookOptions({ hooks: [{ formula: "Stop X. Do Y.", hook: "Stop buying hoodies that pill.", onScreenText: "Stop. Read the tag.", why: "Quality is the top question." }, { hook: "" }, ...Array(6).fill({ hook: "Another one." })] });
    assert.equal(options.length, 5);
    assert.equal(options[0].onScreenText, "Stop. Read the tag.");
  });
});

describe("The profile score", () => {
  const parts = PROFILE_PARTS.map((p) => ({ id: p.id, score: p.max / 2, note: "Half there." }));

  test("adds up to 100 across 12 parts", () => {
    assert.equal(PROFILE_PARTS.length, 12);
    assert.equal(PROFILE_PARTS.reduce((s, p) => s + p.max, 0), 100);
  });

  test("scores out of 100 from the parts it could see, and says which it couldn't", () => {
    const raw = { parts: parts.map((p) => (p.id === "recent_activity" || p.id === "story_presence" ? { ...p, score: null } : p)), fixes: ["Put what you sell in the name field."], rewrites: { bio: "Streetwear from fabric that was almost binned." } };
    const s = cleanProfileScore(raw)!;
    assert.equal(s.checkedMax, 84);
    assert.equal(s.total, 50);
    assert.deepEqual(s.parts.filter((p) => p.score === null).map((p) => p.name), ["Recent activity", "Stories"]);
    assert.equal(s.rewrites.bio, "Streetwear from fabric that was almost binned.");
  });

  test("a score can't go past a part's points or below zero", () => {
    const s = cleanProfileScore({ parts: PROFILE_PARTS.map((p) => ({ id: p.id, score: p.id === "photo" ? 40 : -3 })) })!;
    assert.equal(s.parts.find((p) => p.id === "photo")?.score, 6);
    assert.equal(s.total, 6);
  });

  test("too little to see means no score at all", () => {
    assert.equal(cleanProfileScore({ parts: [{ id: "photo", score: 6 }] }), null);
  });
});
