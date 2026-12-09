import type { AnalysisSection } from "@/lib/intelligence/types";

/** The analysis page's tabs, in order. The URL keeps the open one (?tab=content). */
export const TABS: { id: AnalysisSection; label: string }[] = [
  { id: "strategy", label: "Strategy" },
  { id: "content", label: "Content" },
  { id: "mindmap", label: "Mind map" },
  { id: "research", label: "Research" },
];

export const isSection = (value: string | null | undefined): value is AnalysisSection => TABS.some((t) => t.id === value);

/** The question bar's placeholder on each tab. */
export const ASK_PLACEHOLDER: Record<AnalysisSection, string> = {
  strategy: "Ask Loopy about your plan…",
  content: "Ask Loopy about these scripts…",
  mindmap: "Ask Loopy about the mind map…",
  research: "Ask Loopy about the research…",
};

/** The heading over each tab's own questions. */
export const THREAD_TITLE: Record<AnalysisSection, string> = {
  strategy: "Questions about your plan",
  content: "Questions about your scripts",
  mindmap: "Questions about the mind map",
  research: "Questions about the research",
};

/** Questions worth asking on each tab before there are any of your own. */
export const STARTERS: Record<AnalysisSection, string[]> = {
  strategy: ["What should I do first today?", "Make Day 1 easier for a team of one", "How do I beat my biggest competitor?"],
  content: ["Which script should I film first?", "Write captions and hashtags for these videos", "Make the hooks punchier"],
  mindmap: ["Explain the big idea in two lines", "Which part of the plan matters most this week?", "What can I skip if I'm short on time?"],
  research: ["What are my buyers most worried about?", "Which competitor ad should I learn from?", "Where is the gap my competitors leave?"],
};

export const EASE_OUT = [0.22, 1, 0.36, 1] as const;

/** Each part of a tab rises in after the one before it. */
export const rise = (i: number, animate = true) =>
  animate
    ? {
        initial: { opacity: 0, y: 14 },
        animate: { opacity: 1, y: 0 },
        transition: { duration: 0.42, ease: EASE_OUT, delay: 0.05 + i * 0.07 },
      }
    : {};
