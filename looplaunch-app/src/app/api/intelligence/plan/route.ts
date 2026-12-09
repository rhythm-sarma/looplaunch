/**
 * POST  /api/intelligence/plan  { sessionId, messageId, part: "plan" | "scripts" | "captions" | "hooks", scriptId? }
 * PATCH /api/intelligence/plan  { sessionId, messageId, doneDays: number[] }
 *                               { sessionId, messageId, useHook: { scriptId, index } }
 *
 * The analysis page shows a strategy as tabs (src/lib/intelligence/plan.ts). POST returns what's
 * saved on the strategy's message, or writes it once (one AI call) and saves it there: the plan
 * as soon as a strategy is written (and the first time an older analysis opens), the scripts
 * (with their captions) when the founder slides to ask for them, captions for older script sets,
 * and a script's hook lab. PATCH saves the days ticked off, or swaps a script's hook for one from
 * its hook lab (the old one joins the options, so it can be swapped back).
 */

import { NextResponse } from "next/server";
import { writeCaptions, writeHookOptions, writeStrategyPlan, writeVideoScripts } from "@/lib/ai/gemini";
import { canUseSession } from "@/lib/auth/session-access";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { stripDashes } from "@/lib/intelligence/humanize";
import { cleanCaption, cleanHookOptions } from "@/lib/intelligence/instagram";
import { cleanPlan, cleanScripts, planDaysFrom, planOf } from "@/lib/intelligence/plan";
import { getSession, updateMessage } from "@/lib/intelligence/store";
import type { ChatMessage, HookOption, IntelligenceSession, PlanDay, StrategyPlan, VideoScript } from "@/lib/intelligence/types";
import { MIN_PLAN_STEPS } from "@/lib/plan-email/plan";
import { rejectIfTooMany } from "@/lib/security/rate-limit";

/** Well under Cloudflare's 100 s, so a slow model gets an answer back rather than a dropped request. */
const TIMEOUT_MS = 75_000;

// One run per strategy and part at a time (a double click or two open tabs mustn't pay twice).
const state = globalThis as unknown as { __planRuns?: Map<string, Promise<StrategyPlan | VideoScript[] | HookOption[] | null>> };
const running = (state.__planRuns ??= new Map());

type Part = "plan" | "scripts" | "captions" | "hooks";
const PARTS: Part[] = ["plan", "scripts", "captions", "hooks"];

/** The strategy's scripts as saved right now, so a write never undoes another one made meanwhile. */
async function savedScripts(sessionId: string, messageId: string): Promise<VideoScript[]> {
  const session = await getSession(sessionId);
  return session?.messages?.find((m) => m.id === messageId)?.scripts ?? [];
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("timed out")), TIMEOUT_MS);
    }),
  ]).finally(() => clearTimeout(timer));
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
  const days = planDaysFrom(strategy.content);
  if (days.length < MIN_PLAN_STEPS) return NextResponse.json({ error: "This answer isn't a day-by-day strategy." }, { status: 422 });
  return { session, strategy, days, userId: claims.userId };
}

async function writePlan(session: IntelligenceSession, strategy: ChatMessage, days: PlanDay[]): Promise<StrategyPlan | null> {
  try {
    const raw = await withTimeout(
      writeStrategyPlan({
        company: businessOf(session),
        market: session.marketIntelligence?.research?.market,
        strategy: stripDashes(strategy.content),
        days: days.map((d) => ({ day: d.day, task: d.task })),
      })
    );
    const plan = cleanPlan(raw, days);
    if (!plan) return null;
    await updateMessage(session.id, strategy.id, { plan });
    return plan;
  } catch (error) {
    console.warn(`[Plan] Couldn't lay out the plan for ${session.id}:`, message(error));
    return null;
  }
}

async function writeScripts(session: IntelligenceSession, strategy: ChatMessage): Promise<VideoScript[] | null> {
  const plan = planOf(strategy);
  try {
    const raw = await withTimeout(
      writeVideoScripts({
        company: businessOf(session),
        market: session.marketIntelligence?.research?.market,
        strategy: stripDashes(strategy.content),
        days: plan.days.map((d) => ({ day: d.day, title: d.title, task: d.task })),
      })
    );
    const scripts = cleanScripts(raw, plan.days.length);
    if (!scripts.length) return null;
    await updateMessage(session.id, strategy.id, { scripts });
    return scripts;
  } catch (error) {
    console.warn(`[Plan] Couldn't write the scripts for ${session.id}:`, message(error));
    return null;
  }
}

/** Captions for the scripts written before captions came with them. */
async function writeScriptCaptions(session: IntelligenceSession, strategy: ChatMessage): Promise<VideoScript[] | null> {
  const missing = (await savedScripts(session.id, strategy.id)).filter((s) => !s.caption);
  if (!missing.length) return savedScripts(session.id, strategy.id);
  try {
    const raw = await withTimeout(
      writeCaptions({
        company: businessOf(session),
        market: session.marketIntelligence?.research?.market,
        strategy: stripDashes(strategy.content),
        scripts: missing.map((s) => ({ id: s.id, title: s.title, hook: s.hook, say: s.say, cta: s.cta })),
      })
    );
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
    console.warn(`[Plan] Couldn't write captions for ${session.id}:`, message(error));
    return null;
  }
}

/** The hook lab for one script: five other openings, saved with it. */
async function writeHooks(session: IntelligenceSession, strategy: ChatMessage, scriptId: string): Promise<HookOption[] | null> {
  const script = (await savedScripts(session.id, strategy.id)).find((s) => s.id === scriptId);
  if (!script) return null;
  if (script.hookOptions?.length) return script.hookOptions;
  try {
    const raw = await withTimeout(
      writeHookOptions({
        company: businessOf(session),
        market: session.marketIntelligence?.research?.market,
        script: { title: script.title, hook: script.hook, openingShot: script.openingShot, say: script.say, onScreenText: script.onScreenText },
      })
    );
    const hookOptions = cleanHookOptions(raw);
    if (!hookOptions.length) return null;
    const scripts = (await savedScripts(session.id, strategy.id)).map((s) => (s.id === scriptId ? { ...s, hookOptions } : s));
    await updateMessage(session.id, strategy.id, { scripts });
    return hookOptions;
  } catch (error) {
    console.warn(`[Plan] Couldn't write hooks for ${session.id}:`, message(error));
    return null;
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

  const body = (await request.json().catch(() => null)) as { sessionId?: unknown; messageId?: unknown; part?: unknown; scriptId?: unknown } | null;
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

  const result = await run;
  if (!result) return NextResponse.json({ error: FAILED[part], retryable: true }, { status: 503 });
  return NextResponse.json(part === "plan" ? { plan: result } : part === "hooks" ? { hookOptions: result } : { scripts: result });
}

export async function PATCH(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as { sessionId?: unknown; messageId?: unknown; doneDays?: unknown; useHook?: unknown } | null;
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
    const choice = Number.isInteger(index) ? script?.hookOptions?.[index as number] : undefined;
    if (!script || !choice) return NextResponse.json({ error: "That hook isn't in this script's hook lab." }, { status: 400 });
    const previous: HookOption = { formula: "The opening before", hook: script.hook, onScreenText: script.onScreenText, why: "" };
    const updated = scripts.map((s) =>
      s.id === script.id
        ? { ...s, hook: choice.hook, onScreenText: choice.onScreenText || s.onScreenText, hookOptions: s.hookOptions!.map((o, i) => (i === index ? previous : o)) }
        : s
    );
    await updateMessage(session.id, strategy.id, { scripts: updated });
    return NextResponse.json({ scripts: updated });
  }

  const doneDays = [...new Set((Array.isArray(body?.doneDays) ? body.doneDays : []).filter((n): n is number => Number.isInteger(n) && n >= 0 && n < days.length))].sort(
    (a, b) => a - b
  );
  await updateMessage(session.id, strategy.id, { doneDays });
  return NextResponse.json({ doneDays });
}
