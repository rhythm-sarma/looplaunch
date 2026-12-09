/**
 * Messages that aren't questions ("ok", "thanks", "cool", "theek hai") get a short reply without
 * calling the model. Each one used to cost a full Gemini answer, and an "ok" after an offer once
 * produced a whole set of video scripts nobody had asked for. No I/O: the ask route uses it.
 */

import type { AnalysisSection } from "./types";

/** Acknowledgements, thanks and greetings, in English and the Hinglish founders type. */
const SMALL_TALK =
  /^(?:ok+|okay+|okie|okies|k+|kk|cool|nice|great|good|awesome|amazing|perfect|wow|lol|haha+|hmm+|hm+|right|correct|true|alright|all right|sure|fine|done|noted|understood|got it|gotcha|makes sense|sounds good|will do|yes|yeah|yep|yup|ya|yaa|no|nope|nah|haan|ha|han|theek hai|thik hai|thik h|achha|accha|acha|badhiya|mast|thanks|thank you|thankyou|thank u|thanks a lot|thank you so much|thank you very much|thx|ty|tysm|hi|hello|hey|hii+|heyy+)(?: (?:ok+|okay|thanks|thank you|thx|cool|great|got it|bro|man|loopy|sir|ji|yaar))*$/;

/** The words of a message, without emoji, punctuation or extra spaces. */
const words = (text: string) =>
  text
    .toLowerCase()
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, " ")
    .replace(/[^\p{L}\p{N}\s']/gu, " ")
    .replace(/\s+/g, " ")
    .trim();

/** True for a message that isn't a question: "ok", "thanks!", "👍", "theek hai", "hi". */
export function isSmallTalk(text: string): boolean {
  const w = words(text);
  if (!w) return text.trim().length > 0; // only emoji or punctuation
  return w.length <= 40 && SMALL_TALK.test(w);
}

const NEXT: Record<AnalysisSection, string> = {
  strategy: "Tick a day off when it's done, or ask me about any step and I'll go deeper.",
  content: "Pick a script to film first, or tell me what to change in one.",
  mindmap: "Open any branch to read it in full, or ask me about one part of the plan.",
  research: "Ask me about a buyer question, an ad or a competitor here and I'll tell you what it means for you.",
};

/** Loopy's short reply: what to do next on this tab, no model call. */
export function smallTalkReply(text: string, section: AnalysisSection): string {
  const w = words(text);
  if (/^(hi|hello|hey|hii+|heyy+)\b/.test(w)) return `Hi! ${NEXT[section]}`;
  if (/^(thanks|thank|thx|ty|tysm)\b/.test(w)) return `Happy to help. ${NEXT[section]}`;
  return `Got it. ${NEXT[section]}`;
}
