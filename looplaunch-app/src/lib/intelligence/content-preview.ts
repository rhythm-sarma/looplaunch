/**
 * What the Content tab's four cards show before they're opened: the best hours, a few videos, the
 * newest story, the top searches. Taken from what's already saved with the analysis, so it never
 * searches for anything. No I/O: the status route and the page share it.
 */

import type { ContentIntel, ContentPreview } from "./types";

export function contentPreviewOf(intel: ContentIntel | undefined): ContentPreview | undefined {
  if (!intel) return undefined;
  const t = intel.bestTime;
  const story = intel.news[0];
  return {
    term: intel.term,
    time: t && {
      window: t.bestWindow,
      hours: t.bestWindow ? t.hours : undefined,
      months: t.months.map((m) => ({ label: m.label, value: m.value })),
      peakMonths: t.peakMonths,
    },
    videos: { count: intel.videos.length, thumbnails: intel.videos.flatMap((v) => (v.thumbnail ? [v.thumbnail] : [])).slice(0, 3) },
    news: story && { title: story.title, source: story.source, count: intel.news.length },
    keywords: { count: intel.keywords.length, top: intel.keywords.slice(0, 4).map((k) => k.phrase) },
  };
}

/** 18 → "6 PM" */
export const hourName = (h: number) => `${h % 12 === 0 ? 12 : h % 12} ${h % 24 < 12 ? "AM" : "PM"}`;

/** Is this hour one of the best three? The window may pass midnight (23 to 2). */
export const inBestWindow = (hour: number, window: { start: number; end: number } | undefined) =>
  window !== undefined && (hour - window.start + 24) % 24 < (window.end - window.start + 24) % 24;
