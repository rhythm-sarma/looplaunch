/**
 * The kind of work a plan's day is (filming, posting, messages…), from its words. The Strategy tab
 * and the Excel download pick the day's icon by it, so a day looks the same in both.
 */

export type DayKind = "write" | "review" | "film" | "message" | "store" | "post";

/** What each icon means, in words (the Excel pictures' description) */
export const DAY_KIND_LABEL: Record<DayKind, string> = {
  write: "Write or fix something",
  review: "Check the numbers",
  film: "Film",
  message: "Messages",
  store: "Store",
  post: "Post",
};

// The first match wins, so what the day opens with ("Film store reel") is checked before where it happens.
const RULES: [RegExp, DayKind][] = [
  [/^(?:audit|draft|write|pick|clean|fix|update|rewrite)\b/i, "write"],
  [/\b(?:review|metrics?|analy\w+|measure|track)\b/i, "review"],
  [/\b(?:film|record|shoot|batch)\b/i, "film"],
  [/\b(?:dms?|messages?|whatsapp|polls?|invite|reply|comments?|templates?|emails?)\b/i, "message"],
  [/\b(?:stores?|host|display|marketplaces?|pop-?up|shop)\b/i, "store"],
  [/\b(?:post|publish|launch|share|reels?|carousel|shorts?|story|video|campaign|ads?)\b/i, "post"],
];

export function dayKind(day: { title: string; task: string }): DayKind {
  for (const text of [day.title, day.task]) {
    const rule = RULES.find(([words]) => words.test(text));
    if (rule) return rule[1];
  }
  return "write";
}
