import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { fileIndustryCodes, industryCodes, industryFilter, industrySections, pickFrameworkMatches } from "../industry-codes";

describe("industry codes for the framework search", () => {
  // Every industry the business profiler wrote on real analyses (2026-12-24), and what they should find
  const seen: [string, string[]][] = [
    ["Tech & SaaS", ["saas"]],
    ["Fashion & Apparel", ["fashion"]],
    ["Fashion & Apparel / Thrift", ["fashion"]],
    ["Apparel & Fashion (Streetwear)", ["fashion"]],
    ["E-commerce & Sustainable Fashion (Thrift / Preloved)", ["fashion"]],
    ["E-commerce SaaS / No-Code Website Builder", ["saas"]],
    ["Technology & Internet Services", ["saas"]],
    ["AI Automation Agency / Artificial Intelligence", ["saas"]],
    ["Artificial Intelligence & Automation Services", ["saas"]],
    ["Software Quality Assurance & Testing Services", ["saas"]],
    ["Consumer Electronics", ["cce"]],
    ["Consumer Electronics & Technology", ["cce"]],
    ["Testing and Documentation / Novelty Goods", []],
  ];
  for (const [text, codes] of seen) test(`"${text}"`, () => assert.deepEqual(industryCodes(text), codes));

  test("the onboarding dropdown", () => {
    assert.deepEqual(industryCodes("Food & Beverage"), ["fnb"]);
    assert.deepEqual(industryCodes("Health & Fitness"), ["hfw"]);
    assert.deepEqual(industryCodes("Beauty & Skincare"), ["beauty"]);
    assert.deepEqual(industryCodes("Jewelry & Accessories"), ["fashion"]);
    assert.deepEqual(industryCodes("Home & Decor"), []);
    assert.deepEqual(industryCodes("Other"), []);
  });

  test("businesses whose documents never matched before", () => {
    assert.deepEqual(industryCodes("Cafe & Restaurant"), ["fnb"]);
    assert.deepEqual(industryCodes("Cloud kitchen"), ["fnb"]);
    assert.deepEqual(industryCodes("Gym"), ["hfw"]);
    assert.deepEqual(industryCodes("Skincare"), ["beauty"]);
    assert.deepEqual(industryCodes("Footwear"), ["fashion"]);
  });

  test("no false matches from look-alike words", () => {
    assert.deepEqual(industryCodes("Team building workshops"), []); // "tea" inside "team"
    assert.deepEqual(industryCodes("Sai Logistics"), []); // "ai" inside a name
    assert.deepEqual(industryCodes("Software"), ["saas"]); // "ware", not "wear"
  });

  test("the file names in data/frameworks", () => {
    const files: [string, string[]][] = [
      ["Industry Research F&B.docx", ["fnb"]],
      ["FandB.docx", ["fnb"]],
      ["Food_and_Beverage_25_Strategy_Records.docx", ["fnb"]],
      ["Industry Research  Jewellery_261224064715.pdf", ["fashion"]],
      ["Beauty_25_Strategy_Records (1).docx", ["beauty"]],
      ["Beauty scripts.pdf", ["beauty"]],
      ["Fashion_25_Strategy_Records.pdf", ["fashion"]],
      // "loop tech" is the company, not a software industry
      ["Industry Research - Beauty & Skincare- loop tech.docx", ["beauty"]],
      ["Industry Research Clothes fashion - loop tech_261224064159.pdf", ["fashion"]],
      ["Fashion footwear Industry Research - loop tech_261224064605.pdf", ["fashion"]],
      ["Loop_Launch_SaaS_Framework.md", ["saas"]],
      ["loop-cce-batch1-pointers.docx", ["cce"]],
      ["loop-hfw-batch2-pointers.docx", ["hfw"]],
      ["loop-fnb-batch3-pointers.docx", ["fnb"]],
      ["loop-beauty-strategies-batch4.docx", ["beauty"]],
      ["loop-fashion-strategies-batch3 (1).docx", ["fashion"]],
      ["loop-strategy-template.docx", []],
      // Covers two industries: its parts are tagged by their own headings
      ["Content Script - Fashion(comp.)_F&B(individual).docx", ["fnb", "fashion"]],
    ];
    for (const [name, codes] of files) assert.deepEqual(fileIndustryCodes(name), codes, name);
  });
});

describe("industryFilter", () => {
  test("the profiler's industry decides, as codes", () => {
    assert.equal(industryFilter({ industry: "Cafe & Restaurant", pickedIndustry: "Food & Beverage" }), "fnb");
  });
  test("a wrong dropdown pick doesn't add codes when the industry has its own", () => {
    assert.equal(industryFilter({ industry: "Consumer Electronics", pickedIndustry: "Tech & SaaS" }), "cce");
  });
  test("falls back to the pick, then the core offer", () => {
    assert.equal(industryFilter({ industry: "Novelty Goods", pickedIndustry: "Health & Fitness" }), "hfw");
    assert.equal(industryFilter({ industry: "Novelty Goods", pickedIndustry: "Other", coreOffer: "Cold-pressed juice subscriptions" }), "fnb");
  });
  test("no code at all: general only, or every industry when nothing is known", () => {
    assert.equal(industryFilter({ industry: "Home & Decor" }), "general");
    // Raw text here once matched "cce" inside "Success" in the database's contains-match
    assert.equal(industryFilter({ industry: "Business Success Coaching", pickedIndustry: "Education & Coaching" }), "general");
    assert.equal(industryFilter({}), null);
  });
  test("the filters the probes use", () => {
    assert.equal(industryFilter({ industry: "Gym" }), "hfw");
    assert.equal(industryFilter({ industry: "Consumer Electronics" }), "cce");
    assert.equal(industryFilter({ industry: "Jewelry & Accessories" }), "fashion");
    assert.equal(industryFilter({ industry: "AI Automation Agency" }), "saas");
  });
});

describe("industrySections", () => {
  test("strategy records split by their industry headings", () => {
    const text = "Strategy · Simple Fill-in\nintro\nSTRATEGY RECORD 01 · FASHION & CLOTHING\nA\nSTRATEGY RECORD 02 · JEWELLERY\nB\nSTRATEGY RECORD 03 · BEAUTY & PERSONAL CARE\nC";
    assert.deepEqual(
      industrySections(text).map((s) => s.code),
      [null, "fashion", "fashion", "beauty"]
    );
  });
  test("the content-script file's For … parts", () => {
    const text = "Contents\nFor Clothing\nEp 1\nFor Jewellery\nEp 2\nFor Food & Beverages\nEp 3\nFor a wardrobe upgrade without the paranormal activity, check out the latest collection.";
    const parts = industrySections(text);
    assert.deepEqual(parts.map((s) => s.code), [null, "fashion", "fashion", "fnb"]);
    // A sentence that starts with "For" is not a heading
    assert.match(parts[3].text, /wardrobe upgrade/);
  });
  test("a document with no headings is one part, and nothing is lost", () => {
    const text = "Just one framework\n\nwith paragraphs";
    assert.deepEqual(industrySections(text), [{ code: null, text }]);
  });
});

describe("phones and their accessories are electronics (2026-12-25 check)", () => {
  test("mobile accessories, chargers and smartwatches", () => {
    assert.deepEqual(industryCodes("Mobile Accessories"), ["cce"]);
    assert.deepEqual(industryCodes("Phone cases and chargers"), ["cce"]);
    assert.deepEqual(industryCodes("Smartwatches and power banks"), ["cce"]);
  });
  test("fashion accessories and mobile apps keep their own codes", () => {
    assert.deepEqual(industryCodes("Jewelry & Accessories"), ["fashion"]);
    assert.deepEqual(industryCodes("Handbags and fashion accessories"), ["fashion"]);
    assert.deepEqual(industryCodes("Mobile app development"), ["saas"]);
    assert.deepEqual(industryCodes("Mobile phones and leather phone covers with fashion prints"), ["fashion", "cce"]);
  });
});

describe("the passages Loopy reads", () => {
  const m = (industry: string, similarity: number) => ({ similarity, metadata: { industry } });
  test("the general template no longer takes every slot from an electronics brand", () => {
    const found = [m("general", 0.691), m("general", 0.683), m("general", 0.679), m("general", 0.679), m("general", 0.678), m("cce", 0.674), m("cce", 0.67), m("cce", 0.66), m("cce", 0.65)];
    assert.deepEqual(pickFrameworkMatches(found, "cce", 4).map((x) => x.metadata.industry), ["general", "cce", "cce", "cce"]);
  });
  test("an industry whose own passages already won keeps the same four", () => {
    const found = [m("fnb", 0.72), m("fnb", 0.71), m("fnb", 0.7), m("fnb", 0.69), m("general", 0.6), m("fnb", 0.55)];
    assert.deepEqual(pickFrameworkMatches(found, "fnb", 4), found.slice(0, 4));
  });
  test("fewer own passages than slots: all of them, then the best of the rest", () => {
    const found = [m("neuromarketing", 0.688), m("general", 0.686), m("general", 0.676), m("saas", 0.662), m("saas", 0.64)];
    assert.deepEqual(pickFrameworkMatches(found, "saas", 4).map((x) => x.metadata.industry), ["neuromarketing", "general", "saas", "saas"]);
  });
  test("several codes count as own; no industry means simply the best four", () => {
    const found = [m("general", 0.7), m("general", 0.69), m("fnb", 0.6), m("hfw", 0.59), m("general", 0.58)];
    assert.deepEqual(pickFrameworkMatches(found, "fnb hfw", 3).map((x) => x.metadata.industry), ["general", "fnb", "hfw"]);
    assert.deepEqual(pickFrameworkMatches(found, "general", 2), found.slice(0, 2));
    assert.deepEqual(pickFrameworkMatches(found, null, 2), found.slice(0, 2));
  });
});
