/**
 * POST  /api/intelligence/plan  { sessionId, messageId, part: "plan" | "scripts" }
 * PATCH /api/intelligence/plan  { sessionId, messageId, doneDays: number[] }
 *
 * The analysis page shows a strategy as tabs (src/lib/intelligence/plan.ts). POST returns what's
 * saved on the strategy's message, or writes it once (one AI call) and saves it there: the plan
 * as soon as a strategy is written (and the first time an older analysis opens), the scripts when
 * the founder slides to ask for them. PATCH saves the days they've ticked off.
 */

import { NextResponse } from "next/server";
import { writeStrategyPlan, writeVideoScripts } from "@/lib/ai/gemini";
import { canUseSession } from "@/lib/auth/session-access";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { stripDashes } from "@/lib/intelligence/humanize";
import { cleanPlan, cleanScripts, planDaysFrom, planOf } from "@/lib/intelligence/plan";
import { getSession, updateMessage } from "@/lib/intelligence/store";
import type { ChatMessage, IntelligenceSession, PlanDay, StrategyPlan, VideoScript } from "@/lib/intelligence/types";
import { MIN_PLAN_STEPS } from "@/lib/plan-email/plan";
import { rejectIfTooMany } from "@/lib/security/rate-limit";

/** Well under Cloudflare's 100 s, so a slow model gets an answer back rather than a dropped request. */
const TIMEOUT_MS = 75_000;

// One run per strategy and part at a time (a double click or two open tabs mustn't pay twice).
const state = globalThis as unknown as { __planRuns?: Map<string, Promise<StrategyPlan | VideoScript[] | null>> };
const running = (state.__planRuns ??= new Map());

type Part = "plan" | "scripts";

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

export async function POST(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as { sessionId?: unknown; messageId?: unknown; part?: unknown } | null;
  const part: Part | null = body?.part === "plan" || body?.part === "scripts" ? body.part : null;
  if (!part) return NextResponse.json({ error: "part must be plan or scripts" }, { status: 400 });

  const found = await findStrategy(body);
  if (found instanceof NextResponse) return found;
  const { session, strategy, days, userId } = found;

  if (part === "plan" && strategy.plan?.source === "ai") return NextResponse.json({ plan: strategy.plan });
  if (part === "scripts" && strategy.scripts?.length) return NextResponse.json({ scripts: strategy.scripts });

  const key = `${session.id}:${strategy.id}:${part}`;
  let run = running.get(key);
  if (!run) {
    // Only a new run calls the model, so only a new run counts toward the limit.
    const limited = rejectIfTooMany(request, "plan", userId);
    if (limited) return limited;
    run = (part === "plan" ? writePlan(session, strategy, days) : writeScripts(session, strategy)).finally(() => running.delete(key));
    running.set(key, run);
  }

  const result = await run;
  if (!result) {
    return NextResponse.json(
      {
        error:
          part === "plan"
            ? "Loopy couldn't lay out your plan just now. Please try again in a moment."
            : "Loopy couldn't write the scripts just now. Please try again in a moment.",
        retryable: true,
      },
      { status: 503 }
    );
  }
  return NextResponse.json(part === "plan" ? { plan: result } : { scripts: result });
}

export async function PATCH(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;

  const body = (await request.json().catch(() => null)) as { sessionId?: unknown; messageId?: unknown; doneDays?: unknown } | null;
  const found = await findStrategy(body);
  if (found instanceof NextResponse) return found;
  const { session, strategy, days, userId } = found;

  const limited = rejectIfTooMany(request, "planTick", userId);
  if (limited) return limited;

  const doneDays = [...new Set((Array.isArray(body?.doneDays) ? body.doneDays : []).filter((n): n is number => Number.isInteger(n) && n >= 0 && n < days.length))].sort(
    (a, b) => a - b
  );
  await updateMessage(session.id, strategy.id, { doneDays });
  return NextResponse.json({ doneDays });
}
