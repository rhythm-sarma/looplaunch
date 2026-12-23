/**
 * Daily plan emails: "Email me each day's step" in an analysis's menu. Day 1 goes out at once,
 * then one step each morning at the chosen hour (sent by src/lib/email/scheduler.ts).
 */

import { isDue, safeTimeZone, zonedParts } from "@/lib/calendar/agenda";
import { groupBy, inBatches } from "@/lib/email/batches";
import { accountEmails, emailSender, sendEmail } from "@/lib/email/brevo";
import { getSession, preloadSessions } from "@/lib/intelligence/store";
import { displayDomain } from "@/lib/intelligence/summary";
import { getSiteUrl } from "@/lib/seo";
import { writeGuides } from "./guides";
import {
  DEFAULT_PLAN_HOUR,
  emailStart,
  latestPlan,
  planEmailHtml,
  planEmailSubject,
  planEmailText,
  planStepDates,
  stepDue,
  type PlanEmailData,
  type PlanEmailStatus,
  type PlanMessage,
} from "./plan";
import {
  claimPlanSends,
  deletePlanEmail,
  findPlanEmail,
  listActivePlanEmails,
  recordPlanFailed,
  recordPlansSent,
  saveGuides,
  savePlanEmail,
  toStatus,
  updatePlanHour,
  type StoredPlanEmail,
} from "./store";

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const pad = (n: number) => String(n).padStart(2, "0");

function localDate(timeZone: string, now: Date): string {
  const p = zonedParts(timeZone, now);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}`;
}

/** For the analysis menu and Settings. */
export async function getPlanEmail(userId: string): Promise<PlanEmailData> {
  if (!emailSender()) return { available: false, subscription: null };
  const stored = await findPlanEmail(userId);
  return { available: stored !== undefined, subscription: stored ? toStatus(stored) : null };
}

/** Send one step of someone's plan to them, with its guide when there is one. */
async function sendStep(plan: Pick<StoredPlanEmail, "sessionId" | "company" | "steps" | "guides" | "dates">, stepIndex: number, to: string): Promise<boolean> {
  const site = getSiteUrl();
  const input = {
    company: plan.company,
    steps: plan.steps,
    stepIndex,
    dates: plan.dates,
    guide: plan.guides[stepIndex] ?? null,
    planUrl: `${site}/intelligence?session=${encodeURIComponent(plan.sessionId)}`,
    manageUrl: `${site}/profile#settings-plan-email`,
  };
  return sendEmail({ to, subject: planEmailSubject(input), html: planEmailHtml(input), text: planEmailText(input), tag: "daily-plan" });
}

/** Write and save the day guides for a plan that's missing them. Never throws. */
async function addGuides(plan: StoredPlanEmail): Promise<void> {
  try {
    const session = await getSession(plan.sessionId);
    if (!session) return;
    const guides = await writeGuides(session, plan.steps);
    if (!guides) return;
    // Keep any guide that was already there.
    plan.guides = plan.steps.map((_, i) => plan.guides[i] ?? guides[i] ?? null);
    await saveGuides(plan.userId, plan.sessionId, plan.steps, plan.guides, plan.dates);
  } catch (error) {
    console.warn("[Plan email] Adding day guides failed:", message(error));
  }
}

export type StartResult =
  | { ok: true; subscription: PlanEmailStatus }
  | { ok: false; error: "unavailable" | "not_found" | "no_plan" | "failed"; message: string };

/**
 * Turn on plan emails for one of the person's own analyses, using its newest day-by-day plan.
 * Day 1 goes out now, so they see straight away what the emails look like.
 */
export async function startPlanEmails(
  user: { id: string; email: string },
  sessionId: string,
  options: { sendHour?: number; timeZone?: string },
  now = new Date()
): Promise<StartResult> {
  if (!emailSender()) return { ok: false, error: "unavailable", message: "Daily emails aren't switched on yet." };

  const session = await getSession(sessionId);
  if (!session || session.userId !== user.id) return { ok: false, error: "not_found", message: "That analysis isn't in your account." };

  const plan = latestPlan(session.messages ?? []);
  if (!plan) return { ok: false, error: "no_plan", message: "This analysis doesn't have a day-by-day plan yet." };

  const sendHour = Number.isInteger(options.sendHour) && options.sendHour! >= 0 && options.sendHour! <= 23 ? options.sendHour! : DEFAULT_PLAN_HOUR;
  const timeZone = safeTimeZone(options.timeZone);
  const company =
    session.onboardingInput?.companyName?.trim() || session.companyIntelligence?.name?.trim() || displayDomain(session.onboardingInput?.website) || "your business";

  // A plan whose founder chose when to start has a date per step: the emails follow those dates.
  const today = localDate(timeZone, now);
  const start = emailStart(planStepDates(plan), today);

  // Loopy writes how to do each day now, so day 1 already has its guide.
  const guides = await writeGuides(session, plan.steps);
  const saved = await savePlanEmail({ userId: user.id, sessionId, company, steps: plan.steps, guides, dates: start.dates, nextStep: start.first, timeZone, sendHour });
  if (!saved) return { ok: false, error: "unavailable", message: "Daily emails aren't set up on the server yet." };
  // The plan starts on a later day: its first email goes out that morning.
  if (!start.sendNow) return { ok: true, subscription: toStatus(saved) };

  try {
    if (!(await sendStep(saved, start.first, user.email))) throw new Error("Email isn't set up.");
  } catch (error) {
    console.error("[Plan email] Sending day 1 failed:", message(error));
    // Start clean next time rather than leaving a plan that never sent.
    await deletePlanEmail(user.id);
    return { ok: false, error: "failed", message: "Couldn't send the first email just now. Please try again in a minute." };
  }

  const nextStep = start.first + 1;
  const done = saved.steps.length <= nextStep;
  await recordPlansSent([user.id], { nextStep, done, date: today });
  return { ok: true, subscription: toStatus({ ...saved, nextStep, status: done ? "done" : "active" }) };
}

export async function stopPlanEmails(userId: string): Promise<boolean> {
  return deletePlanEmail(userId);
}

export async function changePlanHour(userId: string, sendHour: number): Promise<PlanEmailStatus | null> {
  const stored = await updatePlanHour(userId, sendHour);
  return stored ? toStatus(stored) : null;
}

/**
 * A day of a plan said something else ("Change Tuesday's script", approved: script-change.ts). The
 * emails keep their own copy of the steps, so if this person's emails are sending that plan, the
 * changed day's step takes the new words, and its how-to guide is written again before it goes
 * (the morning send writes guides that are missing). Steps already sent stay as they were. Never throws.
 */
export async function followPlanChange(userId: string, sessionId: string, before: PlanMessage[], after: PlanMessage[]): Promise<void> {
  try {
    const stored = await findPlanEmail(userId);
    const old = latestPlan(before);
    const now = latestPlan(after);
    if (!stored || stored.sessionId !== sessionId || !old || !now || old.steps.length !== now.steps.length) return;
    // Only when the emails send the plan that changed
    if (stored.steps.length !== old.steps.length || stored.steps.some((s, i) => s !== old.steps[i])) return;
    const changed = new Set(now.steps.flatMap((s, i) => (s !== old.steps[i] && i >= stored.nextStep ? [i] : [])));
    if (!changed.size) return;
    await saveGuides(
      userId,
      sessionId,
      stored.steps.map((s, i) => (changed.has(i) ? now.steps[i] : s)),
      stored.guides.map((g, i) => (changed.has(i) ? null : g)),
      stored.dates
    );
  } catch (error) {
    console.warn("[Plan email] Following a changed day failed:", message(error));
  }
}

export interface PlanRunSummary {
  active: number;
  due: number;
  sent: number;
  failed: number;
  finished: number;
}

/**
 * The morning send: each person whose hour has come in their time zone gets their next step, once
 * a day. People go a batch at a time (lib/email/batches.ts), so the number of queries grows with
 * the batches, not with the people.
 */
export async function runPlanEmails(now = new Date()): Promise<PlanRunSummary> {
  const people = await listActivePlanEmails();
  const summary: PlanRunSummary = { active: people.length, due: 0, sent: 0, failed: 0, finished: 0 };

  const due = people.flatMap((person) => {
    const { due: isNow, date } = isDue({ ...person, status: "active" }, now);
    return isNow ? [{ ...person, date }] : [];
  });
  summary.due = due.length;

  // Today's date depends on the time zone, so each batch is people who share it.
  for (const batch of groupBy(due, (p) => p.date).flatMap((sameDay) => inBatches(sameDay))) {
    await sendBatch(batch, batch[0].date, summary);
  }
  return summary;
}

async function sendBatch(batch: { userId: string; lastSentOn: string | null }[], date: string, summary: PlanRunSummary): Promise<void> {
  const plans = await claimPlanSends(batch.map((p) => p.userId), date);
  // Every step is out already (shouldn't happen, but never send past the end).
  const over = plans.filter((plan) => plan.nextStep >= plan.steps.length);
  // A step never goes out before its date (a plan that starts on a later day waits; today stays
  // claimed, so it's looked at again tomorrow, not every few minutes).
  const toSend = plans.filter((plan) => plan.nextStep < plan.steps.length && stepDue(plan.dates, plan.nextStep, date));
  const unguided = toSend.filter((plan) => !plan.guides[plan.nextStep]);

  const [emails] = await Promise.all([accountEmails(toSend.map((plan) => plan.userId)), preloadSessions(unguided.map((plan) => plan.sessionId))]);
  // Plans started before the day guides (or whose guides failed to write) get them now, once.
  await Promise.all(unguided.map(addGuides));

  const before = new Map(batch.map((p) => [p.userId, p.lastSentOn]));
  const results = await Promise.all(
    toSend.map(async (plan) => {
      try {
        const to = emails.get(plan.userId);
        if (!to) throw new Error("The account has no email address.");
        if (!(await sendStep(plan, plan.nextStep, to))) throw new Error("Email isn't set up on this server.");
        return plan;
      } catch (error) {
        console.error("[Plan email] Morning send failed for one person:", message(error));
        await recordPlanFailed(plan.userId, message(error), before.get(plan.userId) ?? null);
        summary.failed++;
        return null;
      }
    })
  );
  const sent = results.filter((plan) => plan !== null);
  summary.sent += sent.length;

  const recorded = [...sent.map((plan) => ({ plan, nextStep: plan.nextStep + 1 })), ...over.map((plan) => ({ plan, nextStep: plan.nextStep }))].map((r) => ({
    ...r,
    done: r.nextStep >= r.plan.steps.length,
  }));
  summary.finished += recorded.filter((r) => r.done).length;
  await Promise.all(
    groupBy(recorded, (r) => `${r.nextStep} ${r.done}`).map((same) =>
      recordPlansSent(same.map((r) => r.plan.userId), { nextStep: same[0].nextStep, done: same[0].done, date })
    )
  );
}
