import { Captions, ChartNoAxesColumn, Clapperboard, Clock, Compass, Eye, Filter, Hash, Megaphone, MessageCircle, Mic, Newspaper, PencilLine, Play, Repeat2, Send, Store, TextQuote, Users, Video, type LucideIcon } from "lucide-react";
import { dayKind, type DayKind } from "@/lib/intelligence/day-kind";
import type { ContentTool } from "@/lib/intelligence/types";

/**
 * The analysis page's colours, kept quiet. MARK is the soft one for words and icons, TINT a dark
 * wash of it for an area, and LINE a deeper one for things drawn (the mind map's branches, bars, dots).
 *
 * On Strategy each means one thing all the way down: purple is now (the idea and today's work),
 * blue the number to grow, red "don't", green "do" and done. A script keeps the same three wherever it's
 * shown: purple how it opens, blue the words, green the ask. Pink is the Content section, on every tab.
 *
 * Their dark and light values are in globals.css (--c-purple-mark and so on).
 *
 * LINE passes the dataviz checks on the dark card in this order (purple, red, blue, green: colour-blind ΔE 15.7,
 * normal ΔE 17). Pink sits closer to green for some eyes, so nothing is ever told apart by colour
 * alone: each one comes with its own icon and words.
 */
export const MARK = { purple: "var(--c-purple-mark)", blue: "var(--c-blue-mark)", red: "var(--c-red-mark)", green: "var(--c-green-mark)", pink: "var(--c-pink-mark)" } as const;
export const TINT = { purple: "var(--c-purple-tint)", blue: "var(--c-blue-tint)", red: "var(--c-red-tint)", green: "var(--c-green-tint)", pink: "var(--c-pink-tint)" } as const;
export const LINE = { purple: "var(--c-purple-line)", blue: "var(--c-blue-line)", red: "var(--c-red-line)", green: "var(--c-green-line)", pink: "var(--c-pink-line)" } as const;
/** The lit bars of a chart. In light mode the words' purple is too dark for a bar. */
export const BAR = "var(--c-purple-bar)";
export type Tone = keyof typeof MARK;

/** A colour at this much strength (percent), for borders and washes. Works on the theme's colours, which a hex ending can't. */
export const fade = (color: string, percent: number) => `color-mix(in srgb, ${color} ${percent}%, transparent)`;

/** The parts of a video script. Only the three to get right on camera have a colour: how it opens, the words, the ask. */
export const SCRIPT_PART = {
  opening: { Icon: Eye, tone: "purple" },
  say: { Icon: Mic, tone: "blue" },
  film: { Icon: Video, tone: undefined },
  screen: { Icon: Captions, tone: undefined },
  caption: { Icon: TextQuote, tone: undefined },
  cta: { Icon: Send, tone: "green" },
} as const satisfies Record<string, { Icon: LucideIcon; tone: Tone | undefined }>;

/** The four content tools, the same on the Content tab's cards and in the window they open. */
export const TOOL: Record<ContentTool, { Icon: LucideIcon; tone: Tone; title: string }> = {
  time: { Icon: Clock, tone: "purple", title: "Best time to post" },
  videos: { Icon: Play, tone: "red", title: "Videos to learn from" },
  news: { Icon: Newspaper, tone: "blue", title: "News to post about" },
  keywords: { Icon: Hash, tone: "green", title: "Words people search" },
};
export const TOOLS = Object.keys(TOOL) as ContentTool[];

type Rule = [RegExp, LucideIcon];

/** The icon for each kind of day, on the Strategy tab and in the Excel download. */
export const DAY_ICON: Record<DayKind, LucideIcon> = {
  write: PencilLine,
  review: ChartNoAxesColumn,
  film: Clapperboard,
  message: MessageCircle,
  store: Store,
  post: Send,
};

const PART_RULES: Rule[] = [
  [/\bposition/i, Compass],
  [/\b(?:audience|buyers?)\b/i, Users],
  [/\b(?:content|pillars?)\b/i, Clapperboard],
  [/\b(?:funnels?|journey|conversion)\b/i, Filter],
  [/\b(?:marketplaces?|stores?|pricing)\b/i, Store],
  [/\b(?:retention|loyalty|repeat)\b/i, Repeat2],
  [/\b(?:channels?|voice|tone|ads?|promotion)\b/i, Megaphone],
];

const find = (rules: Rule[], texts: string[]) => {
  for (const text of texts) {
    const rule = rules.find(([words]) => words.test(text));
    if (rule) return rule[1];
  }
};

/** The icon for a day, from the kind of work it is: filming, posting, messages… */
export const dayIcon = (day: { title: string; task: string }): LucideIcon => DAY_ICON[dayKind(day)];

/** The icon for one part of the strategy, from its title. */
export const partIcon = (title: string): LucideIcon => find(PART_RULES, [title]) ?? Compass;
