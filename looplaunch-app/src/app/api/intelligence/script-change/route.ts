/**
 * POST  /api/intelligence/script-change  { sessionId, holderId, scriptId, question }
 *         "Change Tuesday's script" (script-change.ts): saves the question with Loopy's answer, a
 *         card that offers new scripts, then writes the first option into it (one AI call).
 *       { sessionId, messageId }           "Write another": one more option (one AI call).
 *       { sessionId, messageId, waiting }  Joins the run still writing for that answer; never starts one.
 * PATCH /api/intelligence/script-change  { sessionId, messageId, option }
 *         "Use this script": puts that option into the plan (approveScriptChange). No AI.
 *
 * Only the analysis's owner. When Google's AI is slow, POST answers 202 { pending: true, messages }
 * after a minute and the writing goes on; the page asks again with `waiting: true`. An option that
 * couldn't be written leaves the card saved, so "Try again" can write it.
 */

import { NextResponse } from "next/server";
import { writeScriptOption } from "@/lib/ai/gemini";
import { NoAnswerError, isBusyError } from "@/lib/ai/model-fallback";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { stripDashes } from "@/lib/intelligence/humanize";
import { dayLabel } from "@/lib/intelligence/plan";
import {
  approveScriptChange,
  cleanScriptOption,
  findTarget,
  isFreshOption,
  MAX_OPTIONS,
  optionBrief,
  proposalContent,
  scriptChangeTargets,
  withOption,
} from "@/lib/intelligence/script-change";
import { AI_BUSY, settleWithin } from "@/lib/intelligence/still-writing";
import { addMessagesToSession, getSession, updateMessage, updateMessages } from "@/lib/intelligence/store";
import type { ChatMessage, IntelligenceSession, ScriptChange } from "@/lib/intelligence/types";
import { followPlanChange } from "@/lib/plan-email/service";
import { rejectIfTooMany } from "@/lib/security/rate-limit";
import { readJson } from "@/lib/security/request-body";

/** The answer with its new option; "busy" when Google's AI had no room, "stale" when the script is gone, null when the option was no use. */
type Written = ChatMessage | "busy" | "stale" | null;

// One run per answer at a time: a double click or two open tabs mustn't pay twice.
const state = globalThis as unknown as { __scriptChangeRuns?: Map<string, Promise<Written>> };
const running: Map<string, Promise<Written>> = (state.__scriptChangeRuns ??= new Map());

const FAILED = "Loopy couldn't write a new script just now. Please try again in a moment.";
const GONE = "That script isn't in your plan any more.";

const id = () => `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

const businessOf = (session: IntelligenceSession) =>
  session.companyIntelligence ?? { name: session.onboardingInput?.companyName || "the business", industry: "", description: "" };

/** The signed-in owner's analysis, or the response that says why not. */
async function ownSession(body: Record<string, unknown>): Promise<{ session: IntelligenceSession; userId: string } | NextResponse> {
  const claims = await getSignedInClaims();
  if (!claims) return NextResponse.json({ error: "Log in to change your scripts.", loginRequired: true }, { status: 401 });
  if (typeof body.sessionId !== "string" || !body.sessionId) return NextResponse.json({ error: "Missing sessionId" }, { status: 400 });
  const session = await getSession(body.sessionId);
  if (!session || session.userId !== claims.userId) return NextResponse.json({ error: "Analysis not found" }, { status: 404 });
  return { session, userId: claims.userId };
}

/** Writes one more option into the answer, as it's saved when the option arrives. */
async function writeOption(sessionId: string, answerId: string): Promise<Written> {
  const session = await getSession(sessionId);
  const messages = session?.messages ?? [];
  const change = messages.find((m) => m.id === answerId)?.scriptChange;
  if (!session || !change) return null;
  const found = findTarget(messages, change);
  if (!found) return "stale";
  try {
    const raw = await writeScriptOption({
      company: businessOf(session),
      market: session.marketIntelligence?.research?.market,
      strategy: stripDashes(found.strategy.content),
      goal: session.onboardingInput?.thirtyDayGoal || undefined,
      brief: optionBrief(found, change),
    });
    const option = cleanScriptOption(raw, found.script, Boolean(found.dayHolder));
    if (!option || !isFreshOption(option, found.script, change)) return null;
    // Deleted meanwhile: nothing to save it on
    const latest = (await getSession(sessionId))?.messages?.find((m) => m.id === answerId)?.scriptChange;
    if (!latest) return null;
    const next = withOption(latest, option);
    return await updateMessage(sessionId, answerId, { scriptChange: next, content: proposalContent(next) });
  } catch (error) {
    console.warn(`[Script change] Couldn't write an option for ${sessionId}:`, error instanceof Error ? error.message : String(error));
    return isBusyError(error) || error instanceof NoAnswerError ? "busy" : null;
  }
}

export async function POST(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;
  const body = await readJson(request);
  const own = await ownSession(body);
  if (own instanceof NextResponse) return own;
  const { session, userId } = own;
  const messages = session.messages ?? [];

  // The messages to send back with the answer: the new question too, the first time
  let shown: ChatMessage[];
  let answerId: string;
  if (typeof body.messageId === "string") {
    const answer = messages.find((m) => m.id === body.messageId && m.scriptChange);
    if (!answer?.scriptChange) return NextResponse.json({ error: "That isn't a script Loopy offered." }, { status: 404 });
    answerId = answer.id;
    shown = [answer];
    if (!running.has(`${session.id}:${answerId}`)) {
      // The run this page was waiting for has ended: what it saved, if anything, is on the answer
      if (body.waiting === true) return NextResponse.json({ messages: shown, ended: true });
      if (answer.scriptChange.approved !== undefined) {
        return NextResponse.json({ error: "That script is in your plan. Pick the day again to change it." }, { status: 409 });
      }
      if (answer.scriptChange.options.length >= MAX_OPTIONS) {
        return NextResponse.json({ error: `That's ${MAX_OPTIONS} options. Use one, or pick the day again to start over.` }, { status: 409 });
      }
      if (!findTarget(messages, answer.scriptChange)) return NextResponse.json({ error: GONE }, { status: 409 });
      const limited = rejectIfTooMany(request, "scriptChange", userId);
      if (limited) return limited;
    }
  } else {
    const holderId = typeof body.holderId === "string" ? body.holderId : "";
    const scriptId = typeof body.scriptId === "string" ? body.scriptId : "";
    const question = typeof body.question === "string" ? body.question.replace(/\s+/g, " ").trim().slice(0, 200) : "";
    const holder = messages.find((m) => m.id === holderId);
    const week = holder?.week?.n ?? 1;
    const strategyId = holder?.week?.strategyId ?? holderId;
    const found = holder && question ? findTarget(messages, { strategyId, holderId, scriptId, week }) : null;
    if (!found) return NextResponse.json({ error: question ? GONE : "Missing the script or the question." }, { status: question ? 409 : 400 });
    const limited = rejectIfTooMany(request, "scriptChange", userId);
    if (limited) return limited;

    const target = scriptChangeTargets(messages, found.strategy).find((t) => t.holderId === holderId && t.scriptId === scriptId);
    const change: ScriptChange = { strategyId, holderId, scriptId, week, day: found.script.day!, dayLabel: target?.dayLabel ?? dayLabel(found.dayEntry), options: [] };
    const now = new Date().toISOString();
    shown = [
      { id: `msg_u_${id()}`, role: "user", content: question, timestamp: now, section: "content" },
      { id: `msg_a_${id()}`, role: "assistant", content: proposalContent(change), timestamp: now, section: "content", queryIntent: "script_change", scriptChange: change },
    ];
    await addMessagesToSession(session.id, shown);
    answerId = shown[1].id;
  }

  const key = `${session.id}:${answerId}`;
  let run = running.get(key);
  if (!run) {
    run = writeOption(session.id, answerId).finally(() => running.delete(key));
    running.set(key, run);
  }
  const settled = await settleWithin(run);
  if (!settled.done) return NextResponse.json({ pending: true, messages: shown }, { status: 202 });
  const result = settled.value;
  if (!result || result === "busy" || result === "stale") {
    return NextResponse.json(
      { error: result === "busy" ? AI_BUSY : result === "stale" ? GONE : FAILED, retryable: result !== "stale", messages: shown },
      { status: result === "stale" ? 409 : 503 }
    );
  }
  return NextResponse.json({ messages: shown.map((m) => (m.id === result.id ? result : m)) });
}

export async function PATCH(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;
  const body = await readJson(request);
  const own = await ownSession(body);
  if (own instanceof NextResponse) return own;
  const { session, userId } = own;
  if (typeof body.messageId !== "string" || !Number.isInteger(body.option)) {
    return NextResponse.json({ error: "Missing messageId or option" }, { status: 400 });
  }
  const limited = rejectIfTooMany(request, "planTick", userId);
  if (limited) return limited;

  // As they were, for the daily emails to compare with
  const before = [...(session.messages ?? [])];
  const patches = approveScriptChange(before, body.messageId, body.option as number);
  if (typeof patches === "string") return NextResponse.json({ error: patches }, { status: 409 });
  const saved = await updateMessages(session.id, patches);
  if (!saved) return NextResponse.json({ error: "Couldn't put it into your plan just now. Please try again." }, { status: 409 });
  await followPlanChange(userId, session.id, before, (await getSession(session.id))?.messages ?? []);
  return NextResponse.json({ messages: saved });
}
