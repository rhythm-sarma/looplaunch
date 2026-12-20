import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { readAnswerScripts } from "../answer-scripts";

const TWO = `Here are two scripts.

### Script 1: The Waste Reveal

* **Idea**: Show the raw material.
* **Opening shot (0-3s)**: Hold up the bundle. Text on screen: "This was going to the landfill."
* **What to say**: "We took this: factory waste."

### Script 2: Myth vs Reality

* **Idea**: Tackle the confusion.
* **What to say**: "You have been told."
* **Call to action**: Tap the link.

Record these on your phone.`;

const ONE = `A script.

### Reel #1: The "Reality Check"

* **Concept & Angle:** Call out the tax.
* **On-Screen Text:** 
  * 0:00, Stop paying 25%
  * 0:05, Build your store
* **High-Converting CTA:** "Comment **'READY'** below."`;

const words = (t: string) => t.replace(/[*#:]/g, " ").split(/\s+/).filter(Boolean);

describe("readAnswerScripts", () => {
  test("scripts, their parts, and the text around them", () => {
    const r = readAnswerScripts(TWO)!;
    assert.equal(r.before, "Here are two scripts.");
    assert.equal(r.after, "Record these on your phone.");
    assert.deepEqual(r.scripts.map((s) => [s.name, s.title, s.parts.length]), [["Script 1", "The Waste Reveal", 3], ["Script 2", "Myth vs Reality", 3]]);
    assert.equal(r.scripts[0].parts[1].label, "Opening shot (0-3s)");
  });

  test("lines listed under a part stay with it", () => {
    const r = readAnswerScripts(ONE)!;
    assert.deepEqual(r.scripts[0].parts[1], { label: "On-Screen Text", text: "", items: ["0:00, Stop paying 25%", "0:05, Build your store"] });
    assert.equal(r.scripts[0].title, 'The "Reality Check"');
  });

  test("every word comes back, in order", () => {
    for (const text of [TWO, ONE]) {
      const r = readAnswerScripts(text)!;
      const out = [r.before, ...r.scripts.flatMap((s) => [s.name, s.title, ...s.parts.flatMap((p) => [p.label, p.text, ...p.items]), s.note]), r.after].join(" ");
      assert.deepEqual(words(out), words(text).filter((w) => w !== "-"));
    }
  });

  test("a script under a heading with no number is known by its parts", () => {
    const r = readAnswerScripts(`### Your Website Answer\n\n1. **Reduce:** Less waste.\n\n### The Short Video Idea\n\n**Idea:** Match each R.\n\n* **Opening shot (0-3s):** Hold the scraps.\n* **What to say:** "Seven Rs."\n* **Call to action:** Save this.`)!;
    assert.match(r.before, /Reduce:/);
    assert.deepEqual([r.scripts.length, r.scripts[0].name, r.scripts[0].title, r.scripts[0].parts.length], [1, "", "The Short Video Idea", 4]);
    assert.equal(readAnswerScripts("### KPI\n\n**Primary KPI:** Followers.\n**Kill Signal:** None.\n**Format:** Reels."), null);
  });

  test("other answers are left alone", () => {
    assert.equal(readAnswerScripts("First, launch a comparison.\n\n1. **Reduce:** less waste."), null);
    assert.equal(readAnswerScripts("**Hour 1: Setup (Scripts 1 and 2)**\nSet up a workspace."), null);
    assert.equal(readAnswerScripts("### Video 1: Plan\n\nFilm it in your shop."), null);
  });

  test("a script still being typed out shows as soon as it starts", () => {
    assert.equal(readAnswerScripts("### Script 1: The Waste\n\n* **Idea**: Show", true)?.scripts[0].parts.length, 1);
  });
});
