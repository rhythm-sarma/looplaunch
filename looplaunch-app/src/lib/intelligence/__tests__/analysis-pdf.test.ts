import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, test } from "node:test";
import { PDFDocument } from "pdf-lib";
import { analysisPdfFileName, buildAnalysisPdf, leafText } from "../analysis-pdf";
import { parseMindMap } from "../mind-map";
import { cleanPlan, cleanScripts, mindMapFromPlan, planDaysFrom } from "../plan";

const fonts = join(process.cwd(), "public", "fonts", "pdf");

const strategy = `## 7 DAYS

**MON:** Film a reel styling one jacket three ways, priced at ₹899.
**TUE:** Reply to every DM within an hour.

## Why this works

Your buyers want a find, not a catalogue.

**Next step:** Want me to write the ready-to-record scripts for these Reels and Shorts? 💡`;

describe("analysis PDF", () => {
  test("builds a PDF with the answer, then the mind map on its own page", async () => {
    const bytes = await buildAnalysisPdf(
      {
        companyName: "Racksup",
        website: "https://racksup.in",
        title: "Your 7-day strategy for Racksup",
        content: strategy,
        mindMap: parseMindMap(strategy, "Racksup plan"),
        createdAt: new Date("2026-11-22T10:00:00"),
      },
      { regular: readFileSync(join(fonts, "Geist-Regular.ttf")), semibold: readFileSync(join(fonts, "Geist-SemiBold.ttf")) }
    );
    const doc = await PDFDocument.load(bytes);
    assert.equal(doc.getPageCount(), 2);
    assert.equal(doc.getTitle(), "Your 7-day strategy for Racksup");
  });

  test("a laid-out strategy prints like the tabs: the plan, then its scripts, then the map", async () => {
    const plan = cleanPlan(
      {
        bigIdea: { line: "Sell the find, not the catalogue.", detail: "Every jacket is one of a kind." },
        northStar: { metric: "Saves per Reel", how: "Check three days after posting." },
        killSignal: { signal: "Three Reels in a row under 1,000 views", action: "Change the hook first." },
        days: [{ n: 1, title: "Style one jacket", minutes: 45, steps: ["Pick the jacket.", "Film three looks."], why: "It shows range." }],
        stop: ["Posting without prices."],
        start: ["Pricing every post."],
        sections: [{ title: "Audience", body: "College students who **thrift** for one-offs." }],
      },
      planDaysFrom(strategy)
    )!;
    const scripts = cleanScripts(
      {
        scripts: [
          {
            title: "One jacket, three ways",
            hook: '"₹899, three outfits."',
            openingShot: "The jacket on a hanger.",
            say: "One jacket.\nThree ways to wear it.",
            film: "Hanger shot\nLook one\nLook two",
            onScreenText: "1 jacket, 3 fits",
            cta: "DM us to reserve it.",
            day: 1,
            caption: { firstLine: "One jacket, three fits.", body: "Which one is yours?", ask: "Comment 1, 2 or 3.", hashtags: ["#thrift"], searchTerms: [] },
          },
        ],
      },
      2
    );
    const withPlan = await buildAnalysisPdf(
      {
        companyName: "Racksup",
        title: "Your 7-day strategy for Racksup",
        content: strategy,
        plan,
        scripts,
        doneDays: [0],
        mindMap: mindMapFromPlan(plan, scripts, "Racksup", [0]),
        createdAt: new Date("2026-12-13T10:00:00"),
      },
      { regular: readFileSync(join(fonts, "Geist-Regular.ttf")), semibold: readFileSync(join(fonts, "Geist-SemiBold.ttf")) }
    );
    // The plan (its last part keeps its heading with it, so two pages), the scripts on a page of their own, the mind map
    assert.equal((await PDFDocument.load(withPlan)).getPageCount(), 4);
  });

  test("mind map points on paper carry the full step", () => {
    assert.equal(leafText({ label: "Stop", list: ["Posting without prices.", "Leading with eco."] }), "Stop: Posting without prices.; Leading with eco.");
    assert.equal(leafText({ label: "Mon · Style one jacket", detail: "Film a reel.", done: true }), "Mon · Style one jacket (done): Film a reel.");
    assert.equal(leafText({ label: "Mon: Film a reel styling one…", detail: "Film a reel styling one jacket three ways." }), "Mon: Film a reel styling one jacket three ways.");
    assert.equal(leafText({ label: "Carousels", detail: "thrift tips buyers save" }), "Carousels: thrift tips buyers save");
    assert.equal(leafText({ label: "Stop: posting without prices" }), "Stop: posting without prices");
  });

  test("file names are tidy", () => {
    assert.equal(analysisPdfFileName("Racksup.in!", "7-day strategy", new Date(2026, 10, 2)), "loop-launch-racksup-in-7-day-strategy-2026-11-02.pdf");
  });
});
