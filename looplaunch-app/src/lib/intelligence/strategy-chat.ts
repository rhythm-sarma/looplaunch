/**
 * The Strategy tab's chat is for strategy only (the team's ask, 2026-12-19). A question about
 * making content (reels, videos, scripts, captions, posts) gets a short reply that points to the
 * Content section, without a model call, and the suggestions under the chat are only the big
 * decisions: nothing about content, no "What should I do today?" (the plan already says that).
 *
 * isContentQuestion only catches clear cases, so a real strategy question is never turned away.
 * Anything it misses still reaches Loopy, who is told the same rule (plan.ts sectionContextFor).
 *
 * No I/O, so the page and the ask route share it.
 */

import type { ChatMessage } from "./types";

// ─── Content questions ───

/** Marks Loopy's "ask me in the Content section" reply (ChatMessage.queryIntent). */
export const CONTENT_REDIRECT = "content_redirect";

interface ContentWord {
  /** How the reply names it: "You can ask me about reels in the Content section" */
  topic: string;
  match: RegExp;
  /** When the business itself sells this, the word is about their product, not their content */
  product?: RegExp;
}

/** "post Diwali", "post-purchase": after something, not an Instagram post */
const NOT_A_POST = String.raw`(?!-)(?!\s*(?:diwali|holi|eid|christmas|new year|festive|festival|season|purchase|sales?|launch|funding|money|office|covid)\b)`;
const POST = String.raw`post(?:s|ing|ed)?\b${NOT_A_POST}`;

/** In the order the reply picks its word from: "captions for my reels" is about captions. */
const CONTENT_WORDS: ContentWord[] = [
  { topic: "captions", match: /\bcaptions?\b/ },
  { topic: "hashtags", match: /\bhash\s?tags?\b/ },
  { topic: "thumbnails", match: /\bthumbnails?\b/ },
  { topic: "scripts", match: /\b(?:scripts?|voice\s?-?overs?|on-?screen text)\b/, product: /\b(?:scripts?|voice\s?-?overs?)\b/ },
  { topic: "hooks", match: /\bhooks\b|\b(?:the|a|my|this|better|stronger|punchier|opening|catchy|good|new|first) hook\b|\bhook (?:lines?|ideas?|options?)\b/, product: /\bhooks?\b/ },
  // "Reel in more buyers" isn't a Reel
  { topic: "reels", match: /\breels?\b(?! in\b)/, product: /\breels?\b/ },
  { topic: "shorts", match: /\b(?:youtube|yt) shorts?\b|\bshorts? (?:videos?|scripts?|ideas?)\b/ },
  { topic: "shorts", match: /\bshorts\b/, product: /\b(?:shorts|cloth(?:es|ing|s)?|apparel|fashion|wear|garments?|denim|sweatpants)\b/ },
  { topic: "videos", match: /\btiktoks\b|\btiktok (?:videos?|scripts?|ideas?)\b/ },
  // Video ads and video calls are channels, not content to make
  { topic: "videos", match: /\bvideos?\b(?!\s*-?\s*(?:ads?|adverts?|campaigns?|calls?|calling|consult\w*|meetings?)\b)|\bvlogs?\b|\bfootage\b|\b(?:raw|video|short) clips?\b|\bb-?roll\b/, product: /\b(?:videos?|vlogs?|films?|footage)\b/ },
  { topic: "videos", match: /\bfilm(?:ing|ed)\b|\b(?:to|should|can|could|do|i|we|you|and|please) (?:i |we )?film\b|\bfilm (?:a|an|the|this|that|these|it|them|my|our|your|some|more|one|two|\d+)\b/, product: /\bfilm(?:s|ing|makers?)?\b/ },
  { topic: "shoots", match: /\b(?:photo|video|product)\s?-?\s?shoots?\b|\bshoot(?:ing)? (?:a|an|the|this|that|it|my|our|your|with|on)\b/, product: /\b(?:photograph\w*|shoots?|videos?)\b/ },
  { topic: "stories", match: /\b(?:instagram|insta|ig|facebook|fb|whatsapp) (?:stor(?:y|ies)|status(?:es)?)\b|\bstory (?:polls?|stickers?|ideas?|highlights?|slides?|templates?)\b|\b(?:on|in|to|for) (?:my |our |the )?stories\b/ },
  { topic: "carousels", match: /\bcarousels?\b/ },
  { topic: "memes", match: /\bmemes?\b/ },
  // Asking for posts, or when and how often to post
  { topic: "posts", match: new RegExp(String.raw`\b(?:what|which|when|how often|how many|how much|best time|right time|kya|kab|kitni baar)\b[^.?!]{0,40}\b${POST}`) },
  { topic: "posts", match: new RegExp(String.raw`\b(?:write|create|make|design|draft|schedule|plan|publish|give me|need|want)\b[^.?!]{0,40}\bposts?\b${NOT_A_POST}`) },
  { topic: "posts", match: new RegExp(String.raw`\b(?:instagram|insta|ig|linkedin|facebook|fb|social(?: media)?|feed|grid|blog) posts?\b${NOT_A_POST}`) },
  { topic: "posts", match: /\bpost(?:ing)? (?:ideas?|schedules?|calendars?|times?|frequency|designs?|templates?|formats?|kar\w*|kya|daal\w*|dal\w*)\b|\bready[- ]to[- ]post\b/ },
  { topic: "content", match: /\bviral\b|\bugc\b|\btrending (?:audios?|sounds?|songs?|music)\b|\bedit(?:ing)? (?:apps?|tools?|software|styles?|workflows?)\b/ },
  { topic: "content", match: /\bcontent\b/, product: /\bcontent\b/ },
];

/** "If a post looks like a catalogue", "should I post daily": about posts, unless it's really about the sales behind them. */
const A_POST = new RegExp(String.raw`\b(?:a|the|this|that|my|our|these|those|each|every|pinned|last|next|first) posts?\b${NOT_A_POST}|\bpost(?:ing)? (?:daily|every ?day)\b`);
const ABOUT_SALES = /\b(?:sales?|sell(?:ing)?|customers?|clients?|orders?|revenue|buyers?|leads?|money)\b/;

/** Words that only look like content: what a website says, people who follow them, what to say on a call. */
const LOOKALIKES: [RegExp, string][] = [
  [/\b(?:website|web|site|page|homepage|course|app) content\b/g, " "],
  [/\bcontent (?:of|on) (?:my|our|the|your) (?:website|site|page|homepage|app)\b/g, " "],
  [/\b(?:engag\w*|interact\w*) with (?:my|our|your|the|a) (?:content|posts?|videos?|reels?|stor(?:y|ies))\b/g, " "],
  [/\b(?:sales|call|calling|phone|pitch|whatsapp|dm|email|chat|support|reply|welcome|store) scripts?\b/g, " "],
];
const ON_A_CALL = /\b(?:sales|cold|phone) (?:calls?|calling|pitch)\b/;

/** "About Tuesday (Film the Reel): can I move it?" asks about the day: the title isn't their words. */
const DAY_PREFIX = /^\s*about \w+day \(.*?\):\s*/i;
const REQUEST = /^(?:(?:please|also|and|then|now|so|ok|okay|hey|loopy|can you|could you|can u|will you|i want you to|i want to|i need to|help me(?: to)?)[\s,]+)*(?:give|write|make|create|generate|draft|suggest|share|show|tell|plan|design|film|shoot|explain|rewrite|edit|prepare|find|list|send|post|help)\b/;

/** The sentences that ask for something. "My rival posts reels daily. Should I drop my price?" asks about price. */
function asks(text: string): string {
  const sentences = text.split(/(?<=[.?!])\s+|\n+/).filter((s) => s.trim());
  const asking = sentences.filter((s) => s.includes("?") || REQUEST.test(s.trim()));
  return (asking.length ? asking : sentences).join(" ");
}

/** The kind of content a message asks for ("reels", "captions"), or null when it isn't about content. */
function contentTopic(text: string, sells = ""): string | null {
  const offer = sells.toLowerCase();
  let t = asks(text.replace(DAY_PREFIX, "").toLowerCase());
  for (const [pattern, to] of LOOKALIKES) t = t.replace(pattern, to);
  const word = CONTENT_WORDS.find(
    (w) => w.match.test(t) && !(w.product && w.product.test(offer)) && !(w.topic === "scripts" && ON_A_CALL.test(t))
  );
  if (word) return word.topic;
  return A_POST.test(t) && !ABOUT_SALES.test(t) ? "posts" : null;
}

/**
 * A question about making content: "give me 5 reel ideas", "what should I post?", "reel kaise
 * banau?". `sells` is what the business offers, so a brand that sells shorts, or an agency that
 * sells reels, can still ask how to price them.
 */
export const isContentQuestion = (text: string, sells?: string): boolean => contentTopic(text, sells) !== null;

/** What Loopy says to a content question in the Strategy chat: short, and it names what they asked for. */
export function contentRedirectReply(text: string, { sells, hasScripts = false }: { sells?: string; hasScripts?: boolean } = {}): string {
  const topic = contentTopic(text, sells) ?? "content";
  if (topic !== "scripts") return `This page is only for your strategy. You can ask me about ${topic === "content" ? "your content" : topic} in the Content section.`;
  return hasScripts
    ? "This page is only for your strategy. Your scripts are in the Content section, so you can ask me about them there."
    : "This page is only for your strategy. Scripts are written in the Content section: slide to write them there, then ask me anything about them.";
}

/**
 * Loopy sometimes sends a question to the Content section by itself (it's told the same rule). A
 * reply that short and that clear gets the same "Open Content" button.
 */
export const isContentPointer = (answer: string): boolean => answer.length <= 320 && /\bcontent (?:section|tab)\b/i.test(answer);

/** A saved answer that only sends them to the Content section. */
export const isContentRedirect = (answer: Pick<ChatMessage, "queryIntent"> | undefined): boolean => answer?.queryIntent === CONTENT_REDIRECT;

// ─── Requests for scripts ───

const SCRIPT_WORD = /\bscripts?\b/i;
const WRITE_VERB = /\b(?:write|rewrite|give|generate|create|make|draft|prepare|send|share|need|want|get|banao|bana|likho|likh|chahiye|de\s?do)\b/i;
const ASKS_ABOUT = /^(?:how|why|when|where|which|what|who|should|is|are|does|do i|do we|did)\b/i;

/**
 * "Write the scripts for these reels", "can you give me a script for Tuesday", "scripts chahiye":
 * a request for scripts. "How should we film these scripts?" is a question about them, not one.
 */
export function isScriptRequest(text: string): boolean {
  const t = text.trim();
  if (!SCRIPT_WORD.test(t) || !WRITE_VERB.test(t)) return false;
  // "What should I do with the script?" asks about one; "What scripts can you write?" still asks for some.
  return !ASKS_ABOUT.test(t) || /\b(?:write|rewrite|generate|create|draft)\b/i.test(t);
}

/** "Write my scripts", not "write one script like this video": the set the Content section's slider writes. */
export const isScriptSetRequest = (text: string): boolean => isScriptRequest(text) && /\bscripts\b/i.test(text);

// ─── Suggestions ───

/** The big decisions behind any plan, most useful first. `topic` spots one they've already asked about. */
const DECISIONS: { question: string; topic: RegExp }[] = [
  { question: "How do I beat my biggest competitor?", topic: /\b(?:competitors?|rivals?|compet(?:e|ing|ition)|beat|win (?:customers|buyers|clients) from)\b/i },
  { question: "Which buyers should I go after first?", topic: /\b(?:which|what (?:kind|type) of|who are (?:my|our)|target) (?:buyers?|customers?|clients?|audience|niche)\b|\btarget\b|\bniche\b/i },
  { question: "Is my price right for these buyers?", topic: /\bpric(?:e|es|ing)\b|\bcharge\b/i },
  { question: "What could make this plan fail?", topic: /\brisks?\b|\bfail\b|\bgo wrong\b/i },
  { question: "Where should I spend a small budget first?", topic: /\bbudget\b|\bspend\b|\bads?\b/i },
  { question: "Why would someone choose me over the others?", topic: /\bchoose (?:me|us)\b|\bdifferen(?:t|ce|tiate)\b|\bstand out\b|\bposition(?:ing)?\b/i },
  { question: "How do I get people to buy again?", topic: /\b(?:repeat|loyal\w*|buy again|come back|retention)\b/i },
];

/** "What should I do today?", "Make Day 1 easier", "How do I prepare for Tuesday?": the plan answers these. */
const SMALL_STEP =
  /\b(?:today|tomorrow|tonight|right now|this morning|day (?:one|\d+)|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b|\bwhat(?:'s| is| should| do| can)? ?(?:i|we|the)? ?(?:do )?(?:first|next)\b/i;

/** "Rewrite my headline", "Set up the DM automation": jobs to get done, not decisions to make. */
const SMALL_JOB =
  /\b(?:re)?writ(?:e|ing)\b|\bset(?:ting)? up\b|\bautomat\w+|\b(?:dms?|bio|headlines?|banners?|templates?|angles?|examples?)\b|\b(?:exact|specific|right) (?:lines?|words?|phrases?|messages?)\b/i;

const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * The questions to suggest under the Strategy chat: up to two of Loopy's own follow-ups, then the
 * big decisions. Nothing about content, no small steps or jobs, and nothing they've already asked.
 */
export function strategySuggestions(followUps: string[], asked: string[], max = 3): string[] {
  const before = new Set(asked.map(plain));
  const own = followUps
    .filter((q) => !isContentQuestion(q) && !isScriptRequest(q) && !SMALL_STEP.test(q) && !SMALL_JOB.test(q) && !/\b14[- ]day\b/i.test(q) && !before.has(plain(q)))
    .slice(0, 2);
  const covered = [...asked, ...own];
  const decisions = DECISIONS.filter((d) => !covered.some((q) => d.topic.test(q))).map((d) => d.question);
  return [...new Set([...own, ...decisions])].slice(0, max);
}
