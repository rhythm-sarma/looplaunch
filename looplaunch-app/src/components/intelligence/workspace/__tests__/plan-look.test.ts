import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { ChartNoAxesColumn, Clapperboard, Compass, Filter, MessageCircle, PencilLine, Send, Store, type LucideIcon } from "lucide-react";
import { dayIcon, partIcon } from "../plan-look";

// Titles from real plans: the icon says what kind of work the day is.
const DAYS: [string, LucideIcon][] = [
  ["Audit Product Titles", PencilLine],
  ["Draft Reels scripts", PencilLine],
  ["Record Thrift Check Reel", Clapperboard],
  ["Film store contrast Reel", Clapperboard],
  ["Post Vintage Carousel", Send],
  ["Publish Fit Check Reel", Send],
  ["Launch DM Automation", MessageCircle],
  ["Run poll story", MessageCircle],
  ["List on Marketplaces", Store],
  ["Show store experience", Store],
  ["Review and Prep", ChartNoAxesColumn],
  ["Review DMs for scripts", ChartNoAxesColumn],
];

describe("plan-look", () => {
  for (const [title, icon] of DAYS) {
    test(`day: ${title}`, () => assert.equal(dayIcon({ title, task: "" }), icon));
  }

  test("a title that says nothing falls back to the day's task, then to a default", () => {
    assert.equal(dayIcon({ title: "Day one", task: "Film two Reels in your shop" }), Clapperboard);
    assert.equal(dayIcon({ title: "Day one", task: "Rest" }), PencilLine);
  });

  test("the strategy's parts", () => {
    assert.equal(partIcon("Market Positioning"), Compass);
    assert.equal(partIcon("Marketplace Siphoning"), Store);
    assert.equal(partIcon("Customer journey"), Filter);
    assert.equal(partIcon("Something new"), Compass);
  });
});
