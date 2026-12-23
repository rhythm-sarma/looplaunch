import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { contentPreviewOf, hourName, inBestWindow } from "../content-preview";
import type { ContentIntel } from "../types";

const INTEL: ContentIntel = {
  term: "upcycled clothing",
  country: "India",
  timeZone: "Asia/Kolkata",
  collectedAt: "2026-12-01T00:00:00.000Z",
  bestTime: {
    months: [
      { key: "2026-10", label: "Oct", value: 80 },
      { key: "2026-11", label: "Nov", value: 100 },
    ],
    peakMonths: ["Nov", "Oct"],
    trend: "rising",
    hours: Array.from({ length: 24 }, (_, h) => h),
    bestWindow: { start: 18, end: 21 },
  },
  news: [
    { title: "Upcycling takes off", link: "https://n/1", source: "Mint", hook: "Loopy's idea" },
    { title: "Second", link: "https://n/2" },
  ],
  keywords: [{ phrase: "upcycled denim" }, { phrase: "patchwork jacket", rising: "+140%" }],
  hashtags: [],
  captions: ["long caption"],
  limitations: [],
};

describe("The Content cards' previews", () => {
  test("a little of each, from what's saved", () => {
    const p = contentPreviewOf(INTEL)!;
    assert.deepEqual(p.time?.window, { start: 18, end: 21 });
    assert.equal(p.time?.hours?.length, 24);
    assert.deepEqual(p.news, { title: "Upcycling takes off", source: "Mint", count: 2 });
    assert.deepEqual(p.keywords, { count: 2, top: ["upcycled denim", "patchwork jacket"] });
  });

  test("nothing saved yet, or only some of it", () => {
    assert.equal(contentPreviewOf(undefined), undefined);
    const bare = contentPreviewOf({ ...INTEL, bestTime: undefined, news: [], keywords: [] })!;
    assert.equal(bare.time, undefined);
    assert.equal(bare.news, undefined);
    assert.equal(bare.keywords.count, 0);
    const noHours = contentPreviewOf({ ...INTEL, bestTime: { ...INTEL.bestTime!, bestWindow: undefined } })!;
    assert.equal(noHours.time?.hours, undefined, "no best hours, so the months show instead");
  });

  test("an older analysis that saved YouTube videos still previews, without them", () => {
    const older = { ...INTEL, videos: [{ title: "A", link: "https://y/1", thumbnail: "https://i/1.jpg", isShort: true }] } as ContentIntel;
    const p = contentPreviewOf(older)!;
    assert.equal("videos" in p, false);
    assert.deepEqual(p.news, { title: "Upcycling takes off", source: "Mint", count: 2 });
  });

  test("hours read as people say them, and a window may pass midnight", () => {
    assert.deepEqual([0, 9, 12, 18, 24].map(hourName), ["12 AM", "9 AM", "12 PM", "6 PM", "12 AM"]);
    assert.deepEqual([22, 23, 0, 1, 2].map((h) => inBestWindow(h, { start: 23, end: 2 })), [false, true, true, true, false]);
    assert.equal(inBestWindow(5, undefined), false);
  });
});
