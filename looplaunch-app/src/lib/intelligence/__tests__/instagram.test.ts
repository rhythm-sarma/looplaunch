import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { CAPTION_LIMIT, HOOK_FORMULAS, HOOK_TYPES, PROFILE_PARTS, VISIBLE_CHARS, captionText, cleanCaption, cleanHookOptions, cleanProfileScore, hookType } from "../instagram";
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

  test("every formula has one of the kinds", () => {
    assert.equal(HOOK_FORMULAS.length, 26);
    for (const f of HOOK_FORMULAS) assert.ok(HOOK_TYPES.includes(f.type), f.name);
    for (const t of HOOK_TYPES) assert.ok(HOOK_FORMULAS.some((f) => f.type === t), `${t} is used`);
  });

  test("the kind Loopy gives is kept when it's a real one, whatever its case or spacing", () => {
    const [a, b, c] = cleanHookOptions({
      hooks: [
        { type: "question", formula: "", hook: "Is cotton really better?" },
        { type: " Bold  Claim ", formula: "", hook: "You don't need a gym." },
        { type: "Hot take", formula: "", hook: "Nobody wears these." },
      ],
    });
    assert.equal(a.type, "Question");
    assert.equal(b.type, "Bold claim");
    assert.equal(c.type, undefined, "not one of the kinds, and no formula to go by");
    assert.ok(!("type" in c), "no empty key saved");
  });

  test("no kind, or a made-up one: the formula it names says which", () => {
    const [a, b] = cleanHookOptions({
      hooks: [
        { formula: "Stop {buying cheap}. Do {this} instead.", hook: "Stop buying hoodies that pill." },
        { type: "Spicy", formula: "{A} versus {B}. I tried both and it wasn't close.", hook: "Fleece versus French terry." },
      ],
    });
    assert.equal(a.type, "Bold claim");
    assert.equal(b.type, "Contrast");
  });

  test("options saved before kinds: read off the formula, or none", () => {
    assert.equal(hookType({ formula: "{N}% of {group} {surprising fact}." }), "Number");
    assert.equal(hookType({ formula: '"{Question exactly as buyers ask it}": I get this every week.' }), "Question");
    assert.equal(hookType({ formula: "Nobody tells you that pilling starts in the wash." }), undefined, "blanks filled in: can't tell");
    assert.equal(hookType({ formula: "The opening before" }), undefined, "the one a swap put back");
    assert.equal(hookType({}), undefined);
    assert.equal(hookType({ type: 7, formula: null }), undefined);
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
