/**
 * POST  /api/intelligence/plan  { sessionId, messageId, part: "plan" | "scripts" | "captions" | "hooks", scriptId? }
 * PATCH /api/intelligence/plan  { sessionId, messageId, doneDays: number[] }
 *                               { sessionId, messageId, useHook: { scriptId, index } }
 *                               { sessionId, messageId, scriptStatus: { scriptId, status } }
 *
 * The analysis page shows a strategy as tabs (src/lib/intelligence/plan.ts). POST returns what's
 * saved on the strategy's message, or writes it once (one AI call) and saves it there: the plan
 * as soon as a strategy is written (and the first time an older analysis opens), the scripts
 * (with their captions) when the founder slides to ask for them, captions for older script sets,
 * and a script's hook lab. PATCH saves the days ticked off, swaps a script's hook for one from
 * its hook lab (the old one joins the options, so it can be swapped back), or sets a script's
 * place on the Content checklist (to film, editing, ready to post, posted). PATCH never calls AI.
 *
 * When Google's AI is slow, POST answers 202 { pending: true } after a minute and the writing goes
 * on. The page then asks again with `waiting: true`, which joins that run and never starts one.
 */

import { NextResponse } from "next/server";
import { writeCaptions, writeHookOptions, writeStrategyPlan, writeVideoScripts } from "@/lib/ai/gemini";
import { NoAnswerError, isBusyError } from "@/lib/ai/model-fallback";
import { canUseSession } from "@/lib/auth/session-access";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { stripDashes } from "@/lib/intelligence/humanize";
import { cleanCaption, cleanHookOptions } from "@/lib/intelligence/instagram";
import { chatScripts, cleanPlan, cleanScripts, cleanStatus, planDaysFrom, planOf, swapHook, withStatus } from "@/lib/intelligence/plan";
import { AI_BUSY, settleWithin } from "@/lib/intelligence/still-writing";
import { getSession, updateMessage } from "@/lib/intelligence/store";
import type { ChatMessage, HookOption, IntelligenceSession, PlanDay, StrategyPlan, VideoScript } from "@/lib/intelligence/types";
import { MIN_PLAN_STEPS } from "@/lib/plan-email/plan";
import { rejectIfTooMany } from "@/lib/security/rate-limit";
import { readJson } from "@/lib/security/request-body";

/** What a run wrote; "busy" when Google's AI had no room or didn't answer, null when the answer was no use. */
type Written<T> = T | "busy" | null;

// One run per strategy and part at a time (a double click or two open tabs mustn't pay twice).
const state = globalThis as unknown as { __planRuns?: Map<string, Promise<Written<StrategyPlan | VideoScript[] | HookOption[]>>> };
const running = (state.__planRuns ??= new Map());

type Part = "plan" | "scripts" | "captions" | "hooks";
const PARTS: Part[] = ["plan", "scripts", "captions", "hooks"];

/** The strategy's scripts as saved right now, so a write never undoes another one made meanwhile. */
async function savedScripts(sessionId: string, messageId: string): Promise<VideoScript[]> {
  const session = await getSession(sessionId);
  return session?.messages?.find((m) => m.id === messageId)?.scripts ?? [];
}

/** Logs why a part couldn't be written, and tells a busy AI apart from other failures. */
function failed(what: string, sessionId: string, error: unknown): "busy" | null {
  console.warn(`[Plan] Couldn't ${what} for ${sessionId}:`, error instanceof Error ? error.message : String(error));
  return isBusyError(error) || error instanceof NoAnswerError ? "busy" : null;
}

const businessOf = (session: IntelligenceSession) =>
  session.companyIntelligence ?? { name: session.onboardingInput?.companyName || "the business", industry: "", description: "" };

/** The signed-in user, the analysis and the strategy message, or the response that says why not. */
async function findStrategy(
  body: { sessionId?: unknown; messageId?: unknown } | null
): Promise<{ session: IntelligenceSession; strategy: ChatMessage; days: PlanDay[]; userId: string } | NextResponse> {
  const claims = await getSignedInClaims();
  if (!claims) return NextResponse.json({ error: "Log in to see your plan.", loginRequired: true }, { status: 401 });
  if (typeof body?.sessionId !== "string" || typeof body.messageId !== "string") {
    return NextResponse.json({ error: "Missing sessionId or messageId" }, { status: 400 });
  }
  const session = await getSession(body.sessionId);
  if (!session || !(await canUseSession(session))) {
    return NextResponse.json({ error: "Session not found or expired" }, { status: 404 });
  }
  const strategy = session.messages?.find((m) => m.id === body.messageId && m.role === "assistant");
  if (!strategy) return NextResponse.json({ error: "That strategy isn't in this analysis." }, { status: 404 });
  // In the order the strategy's week runs (from the day the founder chose to start, if they did)
  const days = planDaysFrom(strategy.content, strategy.startDate);
  if (days.length < MIN_PLAN_STEPS) return NextResponse.json({ error: "This answer isn't a day-by-day strategy." }, { status: 422 });
  return { session, strategy, days, userId: claims.userId };
}

async function writePlan(session: IntelligenceSession, strategy: ChatMessage, days: PlanDay[]): Promise<Written<StrategyPlan>> {
  try {
    const raw = await writeStrategyPlan({
      company: businessOf(session),
      market: session.marketIntelligence?.research?.market,
      strategy: stripDashes(strategy.content),
      days: days.map((d) => ({ day: d.day, task: d.task })),
    });
    const plan = cleanPlan(raw, days);
    if (!plan) return null;
    await updateMessage(session.id, strategy.id, { plan });
    return plan;
  } catch (error) {
    return failed("lay out the plan", session.id, error);
  }
}

async function writeScripts(session: IntelligenceSession, strategy: ChatMessage): Promise<Written<VideoScript[]>> {
  const plan = planOf(strategy);
  try {
    const raw = await writeVideoScripts({
      company: businessOf(session),
      market: session.marketIntelligence?.research?.market,
      strategy: stripDashes(strategy.content),
      days: plan.days.map((d) => ({ day: d.day, title: d.title, task: d.task })),
      fromChat: chatScripts(session.messages ?? []) || undefined,
    });
    const scripts = cleanScripts(raw, plan.days.length);
    if (!scripts.length) return null;
    await updateMessage(session.id, strategy.id, { scripts });
    return scripts;
  } catch (error) {
    return failed("write the scripts", session.id, error);
  }
}

/** Captions for the scripts written before captions came with them. */
async function writeScriptCaptions(session: IntelligenceSession, strategy: ChatMessage): Promise<Written<VideoScript[]>> {
  const missing = (await savedScripts(session.id, strategy.id)).filter((s) => !s.caption);
  if (!missing.length) return savedScripts(session.id, strategy.id);
  try {
    const raw = await writeCaptions({
      company: businessOf(session),
      market: session.marketIntelligence?.research?.market,
      strategy: stripDashes(strategy.content),
      scripts: missing.map((s) => ({ id: s.id, title: s.title, hook: s.hook, say: s.say, cta: s.cta })),
    });
    const list = raw && typeof raw === "object" && Array.isArray((raw as { captions?: unknown }).captions) ? (raw as { captions: unknown[] }).captions : [];
    const byId = new Map<string, NonNullable<VideoScript["caption"]>>();
    for (const item of list) {
      const id = item && typeof item === "object" ? (item as { id?: unknown }).id : undefined;
      const caption = cleanCaption(item);
      if (typeof id === "string" && caption) byId.set(id, caption);
    }
    if (!byId.size) return null;
    const scripts = (await savedScripts(session.id, strategy.id)).map((s) => (s.caption || !byId.has(s.id) ? s : { ...s, caption: byId.get(s.id) }));
    await updateMessage(session.id, strategy.id, { scripts });
    return scripts;
  } catch (error) {
    return failed("write captions", session.id, error);
  }
}

/** The hook lab for one script: five other openings, saved with it. */
async function writeHooks(session: IntelligenceSession, strategy: ChatMessage, scriptId: string): Promise<Written<HookOption[]>> {
  const script = (await savedScripts(session.id, strategy.id)).find((s) => s.id === scriptId);
  if (!script) return null;
  if (script.hookOptions?.length) return script.hookOptions;
  try {
    const raw = await writeHookOptions({
      company: businessOf(session),
      market: session.marketIntelligence?.research?.market,
      script: { title: script.title, hook: script.hook, openingShot: script.openingShot, say: script.say, onScreenText: script.onScreenText },
    });
    const hookOptions = cleanHookOptions(raw);
    if (!hookOptions.length) return null;
    const scripts = (await savedScripts(session.id, strategy.id)).map((s) => (s.id === scriptId ? { ...s, hookOptions } : s));
    await updateMessage(session.id, strategy.id, { scripts });
    return hookOptions;
  } catch (error) {
    return failed("write hooks", session.id, error);
  }
}

const FAILED: Record<Part, string> = {
  plan: "Loopy couldn't lay out your plan just now. Please try again in a moment.",
  scripts: "Loopy couldn't write the scripts just now. Please try again in a moment.",
  captions: "Loopy couldn't write the captions just now. Please try again in a moment.",
  hooks: "Loopy couldn't write new hooks just now. Please try again in a moment.",
};

export async function POST(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;

  const body = (await readJson(request)) as { sessionId?: unknown; messageId?: unknown; part?: unknown; scriptId?: unknown; waiting?: unknown } | null;
  const part = PARTS.find((p) => p === body?.part);
  if (!part) return NextResponse.json({ error: `part must be one of ${PARTS.join(", ")}` }, { status: 400 });
  const scriptId = typeof body?.scriptId === "string" ? body.scriptId : "";
  if (part === "hooks" && !scriptId) return NextResponse.json({ error: "Missing scriptId" }, { status: 400 });

  const found = await findStrategy(body);
  if (found instanceof NextResponse) return found;
  const { session, strategy, days, userId } = found;

  // Already written: free.
  if (part === "plan" && strategy.plan?.source === "ai") return NextResponse.json({ plan: strategy.plan });
  if (part === "scripts" && strategy.scripts?.length) return NextResponse.json({ scripts: strategy.scripts });
  if (part === "captions" && !strategy.scripts?.length) return NextResponse.json({ error: "Write the scripts first." }, { status: 409 });
  if (part === "captions" && strategy.scripts?.every((s) => s.caption)) return NextResponse.json({ scripts: strategy.scripts });
  const script = strategy.scripts?.find((s) => s.id === scriptId);
  if (part === "hooks" && !script) return NextResponse.json({ error: "That script isn't in this strategy." }, { status: 404 });
  if (part === "hooks" && script?.hookOptions?.length) return NextResponse.json({ hookOptions: script.hookOptions });

  const key = `${session.id}:${strategy.id}:${part}${part === "hooks" ? `:${scriptId}` : ""}`;
  let run = running.get(key);
  if (!run) {
    // The run this page was waiting for ended without anything to save.
    if (body?.waiting === true) return NextResponse.json({ error: FAILED[part], retryable: true }, { status: 503 });
    // Only a new run calls the model, so only a new run counts toward the limit.
    const limited = rejectIfTooMany(request, "plan", userId);
    if (limited) return limited;
    const write =
      part === "plan"
        ? writePlan(session, strategy, days)
        : part === "scripts"
          ? writeScripts(session, strategy)
          : part === "captions"
            ? writeScriptCaptions(session, strategy)
            : writeHooks(session, strategy, scriptId);
    run = write.finally(() => running.delete(key));
    running.set(key, run);
  }

  const settled = await settleWithin(run);
  if (!settled.done) return NextResponse.json({ pending: true }, { status: 202 });
  const result = settled.value;
  if (!result || result === "busy") {
    return NextResponse.json({ error: result === "busy" ? AI_BUSY : FAILED[part], retryable: true }, { status: 503 });
  }
  return NextResponse.json(part === "plan" ? { plan: result } : part === "hooks" ? { hookOptions: result } : { scripts: result });
}

export async function PATCH(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;

  const body = (await readJson(request)) as {
    sessionId?: unknown;
    messageId?: unknown;
    doneDays?: unknown;
    useHook?: unknown;
    scriptStatus?: unknown;
  } | null;
  const found = await findStrategy(body);
  if (found instanceof NextResponse) return found;
  const { session, strategy, days, userId } = found;

  const limited = rejectIfTooMany(request, "planTick", userId);
  if (limited) return limited;

  // A hook from the hook lab becomes the script's opening; the old opening takes its place in
  // the options, so the founder can always swap back.
  if (body?.useHook && typeof body.useHook === "object") {
    const { scriptId, index } = body.useHook as { scriptId?: unknown; index?: unknown };
    const scripts = await savedScripts(session.id, strategy.id);
    const script = scripts.find((s) => s.id === scriptId);
    const swapped = script && Number.isInteger(index) ? swapHook(script, index as number) : null;
    if (!swapped) return NextResponse.json({ error: "That hook isn't in this script's hook lab." }, { status: 400 });
    const updated = scripts.map((s) => (s.id === swapped.id ? swapped : s));
    await updateMessage(session.id, strategy.id, { scripts: updated });
    return NextResponse.json({ scripts: updated });
  }

  // The Content checklist: one script moves to "to film", "editing", "ready to post" or "posted".
  if (body?.scriptStatus && typeof body.scriptStatus === "object") {
    const { scriptId, status: raw } = body.scriptStatus as { scriptId?: unknown; status?: unknown };
    const status = cleanStatus(raw);
    const scripts = await savedScripts(session.id, strategy.id);
    if (!status || !scripts.some((s) => s.id === scriptId)) {
      return NextResponse.json({ error: "That script or status isn't in this checklist." }, { status: 400 });
    }
    const updated = scripts.map((s) => (s.id === scriptId ? withStatus(s, status) : s));
    await updateMessage(session.id, strategy.id, { scripts: updated });
    return NextResponse.json({ scripts: updated });
  }

  const doneDays = [...new Set((Array.isArray(body?.doneDays) ? body.doneDays : []).filter((n): n is number => Number.isInteger(n) && n >= 0 && n < days.length))].sort(
    (a, b) => a - b
  );
  await updateMessage(session.id, strategy.id, { doneDays });
  return NextResponse.json({ doneDays });
}
