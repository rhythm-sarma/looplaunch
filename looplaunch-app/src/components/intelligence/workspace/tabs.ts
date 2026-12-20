import type { AnalysisSection, AskSection } from "@/lib/intelligence/types";

/**
 * The analysis page's tabs, in order. The URL keeps the open one (?tab=content). The mind map
 * comes second (the team's ask, 2026-12-13): the plan, then the plan at a glance, then its videos.
 */
export const TABS: { id: AnalysisSection; label: string }[] = [
  { id: "strategy", label: "Strategy" },
  { id: "mindmap", label: "Mind map" },
  { id: "content", label: "Content" },
  { id: "research", label: "Research" },
];

export const isSection = (value: string | null | undefined): value is AnalysisSection => TABS.some((t) => t.id === value);

/** People ask Loopy on Strategy and Content only (the team's ask, 2026-12-19); the other two tabs just show things. */
export const asksLoopy = (tab: AnalysisSection): tab is AskSection => tab === "strategy" || tab === "content";

/** The question bar's placeholder on each tab. */
export const ASK_PLACEHOLDER: Record<AskSection, string> = {
  strategy: "Ask Loopy about your strategy…",
  content: "Ask Loopy about your content…",
};

/** The heading over each tab's own questions. */
export const THREAD_TITLE: Record<AskSection, string> = {
  strategy: "Questions about your strategy",
  content: "Questions about your content",
};

/** What to ask there, before there are any questions. */
export const THREAD_INTRO: Record<AskSection, string> = {
  strategy: "Ask about buyers, prices, competitors or the plan itself. For videos, captions and posts, ask in Content.",
  content: "Ask for ideas, captions, hooks or changes to a script. Loopy knows your plan.",
};

/** Questions worth asking on the Content tab. (The Strategy tab's come from strategy-chat.ts strategySuggestions.) */
export const CONTENT_STARTERS = {
  withScripts: ["Which script should I film first?", "Write captions and hashtags for these videos", "Make the hooks punchier"],
  beforeScripts: ["What kind of videos fit my buyers?", "How often should I post this week?", "Give me 5 Reel ideas for this plan"],
};

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

/** A highlight sliding to the day (or script) picked from a strip. */
export const SLIDE = { type: "spring", visualDuration: 0.38, bounce: 0.12 } as const;

/** Each part of a tab rises in after the one before it. */
export const rise = (i: number, animate = true) =>
  animate
    ? {
        initial: { opacity: 0, y: 14 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.42, ease: EASE_OUT, delay: 0.05 + i * 0.07 },
      }
    : {};
