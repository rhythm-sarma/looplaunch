/**
 * The Content tab's Instagram tools: a caption for every script, a hook lab with other ways to
 * open a script, and an Instagram profile score out of 100. Loopy writes them (src/lib/ai/
 * gemini.ts); this file holds the rules they follow and checks what comes back, so a caption
 * that breaks a rule is fixed in code rather than trusted.
 *
 * The hook formulas, the caption rules and the profile rubric are adapted from
 * instagram-agent-skill by Jake Schincariol (MIT licence, (c) 2026 Jake Schincariol,
 * https://github.com/Jakeschincariol/instagram-agent-skill).
 *
 * No I/O: the page and the API routes share it.
 */

import { stripDashes } from "./humanize";
import type { HookOption, ProfileScore, ProfileScorePart, ScriptCaption } from "./types";

// ─── Captions ───

/** Instagram shows about this many characters of a caption before "... more". */
export const VISIBLE_CHARS = 125;
/** Instagram's limit for a whole caption. */
export const CAPTION_LIMIT = 2200;
/** Instagram allows five hashtags a post; they label a post rather than spread it. */
export const MAX_HASHTAGS = 5;
/** Tags that describe nothing. */
const EMPTY_TAGS = new Set(["#viral", "#fyp", "#foryou", "#foryoupage", "#explorepage", "#explore", "#trending", "#instagood", "#reels", "#reelsinstagram", "#instareels"]);

/** A link written out ("https://…", "www.…"). Names like "Amazon.in" stay: they read as words. */
const URL = /\b(?:https?:\/\/|www\.)\S+/gi;

const tidy = (value: unknown, max: number) =>
  typeof value === "string" ? stripDashes(value.replace(/\r/g, "").replace(/[ \t]+/g, " ").trim()).slice(0, max).trim() : "";

/** Paragraphs kept apart by one blank line; a written-out link points to the bio instead (captions aren't clickable). */
function paragraphs(text: string): string {
  return text
    .replace(URL, "the link in bio")
    .split(/\n{2,}|\n/)
    .map((p) => p.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n\n");
}

/**
 * A caption checked against the rules: the first line fits before "... more" (anything past
 * it moves into the body), no links, one ask, up to five real hashtags, under 2,200 characters.
 */
export function cleanCaption(raw: unknown): ScriptCaption | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  let firstLine = tidy(r.firstLine, 400).replace(URL, "").replace(/\s+/g, " ").trim();
  let body = paragraphs(tidy(r.body, CAPTION_LIMIT));
  const ask = tidy(r.ask, 200).replace(URL, "the link in bio").replace(/\s+/g, " ").trim();
  if (!firstLine) return undefined;

  // Never a hashtag or a greeting first; the rest of a long first line becomes the body's opening.
  for (let before = ""; before !== firstLine; ) {
    before = firstLine;
    firstLine = firstLine.replace(/^(?:#\S+\s*)+/, "").replace(/^(?:hey|hi|hello)( everyone| guys| all)?[,!.\s]+/i, "").trim();
  }
  if (firstLine.length > VISIBLE_CHARS) {
    const cut = firstLine.lastIndexOf(" ", VISIBLE_CHARS - 1);
    const at = cut > 40 ? cut : VISIBLE_CHARS - 1;
    body = [firstLine.slice(at).trim(), body].filter(Boolean).join("\n\n");
    firstLine = `${firstLine.slice(0, at).replace(/[,;:]$/, "").trim()}${/[.!?]$/.test(firstLine.slice(0, at)) ? "" : "…"}`;
  }

  const hashtags = [
    ...new Set(
      (Array.isArray(r.hashtags) ? r.hashtags : [])
        .map((t) => (typeof t === "string" ? `#${t.replace(/^#+/, "").replace(/[^\p{L}\p{N}_]/gu, "")}` : ""))
        .filter((t) => t.length > 2 && !EMPTY_TAGS.has(t.toLowerCase()))
    ),
  ].slice(0, MAX_HASHTAGS);
  const searchTerms = (Array.isArray(r.searchTerms) ? r.searchTerms : [])
    .map((t) => tidy(t, 60))
    .filter(Boolean)
    .slice(0, 3);

  const caption = { firstLine, body, ask, hashtags, searchTerms };
  // Over the limit (it shouldn't be): trim the body, never the first line or the ask.
  const over = captionText(caption).length - CAPTION_LIMIT;
  if (over > 0) caption.body = caption.body.slice(0, Math.max(0, caption.body.length - over - 1)).trim();
  return caption;
}

/** The caption as it's pasted into Instagram. */
export function captionText(c: ScriptCaption): string {
  return [c.firstLine, c.body, c.ask, c.hashtags.join(" ")].filter(Boolean).join("\n\n");
}

/** The caption rules, for Loopy's prompts. */
export const CAPTION_RULES = `- "firstLine": what shows before Instagram cuts the caption off at "... more": ${VISIBLE_CHARS} characters at most. The video already carries the hook, so this line is the reason to read on or the ask, said plainly. Never a greeting, a hashtag or an emoji first.
- "body": two to four short paragraphs, a blank line between each. Work in two or three phrases people really search for this (as normal words in sentences, not hashtags). No links: captions aren't clickable.
- "ask": exactly one thing to do: comment a single word (say which), save it, or send a DM.
- "hashtags": three to five specific tags that label the topic. Never #viral, #fyp, #explorepage or #foryou.
- "searchTerms": the two or three search phrases you used.`;

// ─── The hook lab ───

/** The kinds of opening. Loopy names one per hook so the five come out different; the page doesn't show it. */
export const HOOK_TYPES = ["Question", "Bold claim", "Number", "Story", "Mistake", "Contrast", "Callout", "Demo", "Deadline"] as const;
export type HookType = (typeof HOOK_TYPES)[number];

/** 26 ways to open a Reel: the shape of the line, what it's good for, and its kind. */
export const HOOK_FORMULAS: { name: string; use: string; type: HookType }[] = [
  { name: "{Specific amount} is what {one mistake} cost me.", use: "trust, fast", type: "Mistake" },
  { name: "Stop {common action}. Do {alternative} instead.", use: "saves and arguments", type: "Bold claim" },
  { name: "Nobody tells you that {uncomfortable truth}.", use: "new audiences", type: "Bold claim" },
  { name: "{This thing} replaced {expensive thing} for {price}.", use: "demos and price gaps", type: "Contrast" },
  { name: "This used to take {long time}. Now it takes {short time}.", use: "process videos where the payoff is speed", type: "Contrast" },
  { name: "I {did thing} for {N days}. Here are the actual numbers.", use: "experiments with real numbers", type: "Number" },
  { name: "You're doing {thing} wrong, and it's not your fault.", use: "teaching without insulting", type: "Mistake" },
  { name: "I spent {N years} {inside the thing}. Here's what we never said.", use: "authority, only if the years are real", type: "Story" },
  { name: "Steal this {artifact}. It took me {time} to get right.", use: "saves and sends", type: "Bold claim" },
  { name: "If you {specific situation}, this fixes it in {short time}.", use: "qualifying the right buyer", type: "Callout" },
  { name: "{N} {things} that {outcome}. Number {k} is the one nobody uses.", use: "keeping viewers to the end", type: "Number" },
  { name: '"{Objection they actually say}." Fine. Here\'s the version that works anyway.', use: "people who said no once", type: "Callout" },
  { name: "{Show the old thing}. {Show the new thing}. {One line on what changed}.", use: "anything visual", type: "Contrast" },
  { name: "{Specific group}, this is the one you've been ignoring.", use: "narrowing to the buyer who converts", type: "Callout" },
  { name: "My first {N} {attempts} did nothing. Here's what changed.", use: "beginners, high comments", type: "Story" },
  { name: '"{Question exactly as buyers ask it}": I get this every week.', use: "search: questions typed the way people type them", type: "Question" },
  { name: "{A} versus {B}. I tried both and it wasn't close.", use: "comments from people who hold an opinion", type: "Contrast" },
  { name: "{Start mid-action.} Watch what this does.", use: "visible results, no setup", type: "Demo" },
  { name: "{Thing} changes on {date}. Do {action} before then.", use: "real deadlines: sales, seasons, launches", type: "Deadline" },
  { name: "You don't need {the thing everyone says you need}.", use: "relief, very high saves", type: "Bold claim" },
  { name: "...and that's when {the turn}.", use: "stories that start mid-scene", type: "Story" },
  { name: "{A well-known saying, flipped.}", use: "making people stop and check", type: "Bold claim" },
  { name: "{N}% of {group} {surprising fact}.", use: "sends, only with a real number", type: "Number" },
  { name: "This is the new {thing}.", use: "physical products", type: "Demo" },
  { name: "There was one {customer} who {outcome} in {time}.", use: "proof before you have your own numbers", type: "Story" },
  { name: "The {fastest / only} {way to get thing} is {the answer}.", use: "one clear claim", type: "Bold claim" },
];

/** A formula's shape with its blanks emptied, so "Stop {x}. Do {y} instead." matches however the blanks were named. */
const shape = (formula: string) =>
  formula
    .toLowerCase()
    .replace(/\{[^}]*\}/g, "{}")
    .replace(/[^a-z0-9{}%]+/g, " ")
    .trim();
const TYPE_BY_SHAPE = new Map(HOOK_FORMULAS.map((f) => [shape(f.name), f.type]));
const TYPE_BY_NAME = new Map(HOOK_TYPES.map((t) => [t.toLowerCase(), t]));

/**
 * An opening's kind: the one Loopy gave it if it's one of HOOK_TYPES, else the kind of the
 * formula it names (options saved before kinds were asked for), else none. The opening a swap put
 * back in the list (plan.ts swapHook calls it "The opening before") has no kind.
 */
export function hookType(option: { type?: unknown; formula?: unknown }): HookType | undefined {
  const given = typeof option.type === "string" ? TYPE_BY_NAME.get(option.type.trim().toLowerCase().replace(/\s+/g, " ")) : undefined;
  return given ?? (typeof option.formula === "string" ? TYPE_BY_SHAPE.get(shape(option.formula)) : undefined);
}

/** Up to five other openings, each with its kind, formula, spoken line, on-screen line and reason. */
export function cleanHookOptions(raw: unknown): HookOption[] {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const list = Array.isArray(raw) ? raw : Array.isArray(r.hooks) ? r.hooks : [];
  const out: HookOption[] = [];
  for (const item of list) {
    const h = item && typeof item === "object" ? (item as Record<string, unknown>) : {};
    const hook = tidy(h.hook, 220);
    if (!hook) continue;
    const formula = tidy(h.formula, 90);
    const type = hookType({ type: h.type, formula });
    out.push({ ...(type ? { type } : {}), formula, hook, onScreenText: tidy(h.onScreenText, 80), why: tidy(h.why, 220) });
    if (out.length === 5) break;
  }
  return out;
}

// ─── The profile score ───

/** The 12 parts of a profile, worth 100 points in all, and what full marks looks like. */
export const PROFILE_PARTS: { id: string; name: string; max: number; full: string }[] = [
  { id: "name_field", name: "Name field", max: 12, full: "The bold name line (30 characters) carries the name plus what they do, in words buyers search." },
  { id: "bio_first_line", name: "Bio, first line", max: 12, full: "Names who it's for and what changes for them, in their words. Not a job title or a row of emoji." },
  { id: "bio_body", name: "Bio, the rest", max: 8, full: "One piece of proof or one specific offer, written as sentences, not a list split by bars." },
  { id: "pinned_three", name: "Pinned posts", max: 10, full: "Three pinned posts doing three jobs: the best proof, the clearest offer, the best introduction." },
  { id: "link", name: "Link", max: 8, full: "One destination that matches what the bio promises. A menu of links converts worse than one door." },
  { id: "highlights", name: "Highlights", max: 8, full: "Four to six highlights named for buyer questions (Prices, Reviews, How to order, About), covers consistent." },
  { id: "grid_legibility", name: "Grid", max: 8, full: "The first nine covers read at thumbnail size and say what the account is about without a tap." },
  { id: "photo", name: "Profile photo", max: 6, full: "A face or a clear logo that still reads at 40 pixels; nothing busy behind it." },
  { id: "handle", name: "Handle", max: 6, full: "Easy to read and say out loud, the same on every platform, no stacked underscores or numbers." },
  { id: "category_contact", name: "Category and contact", max: 6, full: "A professional account with the right category and contact buttons that work." },
  { id: "recent_activity", name: "Recent activity", max: 10, full: "Posted in the last seven days, with replies to comments on the latest post." },
  { id: "story_presence", name: "Stories", max: 6, full: "A story up right now, or most days (the ring around the photo shows it)." },
];

/** The score Loopy gave, checked: every part present, each score within its points, unknown parts left out of the total. */
export function cleanProfileScore(raw: unknown, now = new Date()): ProfileScore | null {
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : null;
  if (!r) return null;
  const given = new Map<string, Record<string, unknown>>();
  for (const p of Array.isArray(r.parts) ? r.parts : []) {
    const part = p && typeof p === "object" ? (p as Record<string, unknown>) : {};
    if (typeof part.id === "string") given.set(part.id, part);
  }
  const parts: ProfileScorePart[] = PROFILE_PARTS.map((def) => {
    const g = given.get(def.id) ?? {};
    const n = typeof g.score === "number" && Number.isFinite(g.score) ? Math.round(Math.min(def.max, Math.max(0, g.score))) : null;
    return { id: def.id, name: def.name, max: def.max, score: n, note: tidy(g.note, 240) };
  });
  const checked = parts.filter((p) => p.score !== null);
  if (checked.length < 4) return null; // too little was visible to score honestly
  const got = checked.reduce((sum, p) => sum + (p.score ?? 0), 0);
  const checkedMax = checked.reduce((sum, p) => sum + p.max, 0);

  const rw = r.rewrites && typeof r.rewrites === "object" ? (r.rewrites as Record<string, unknown>) : {};
  const list = (v: unknown, n: number, max: number) => (Array.isArray(v) ? v.map((x) => tidy(x, max)).filter(Boolean).slice(0, n) : []);
  const highlights = list(rw.highlights, 6, 30);
  const pinned = list(rw.pinned, 3, 200);
  return {
    total: Math.round((got / checkedMax) * 100),
    checkedMax,
    parts,
    fixes: list(r.fixes, 3, 240),
    rewrites: {
      nameField: tidy(rw.nameField, 64) || undefined,
      bio: tidy(rw.bio, 300) || undefined,
      highlights: highlights.length ? highlights : undefined,
      pinned: pinned.length ? pinned : undefined,
    },
    scoredAt: now.toISOString(),
  };
}
