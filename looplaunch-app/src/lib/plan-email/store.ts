/**
 * The plan_emails table (supabase/migrations/013_plan_emails.sql), read and written with the
 * service key only: row level security has no policies.
 */

import { sharedCache } from "@/lib/cache/shared-cache";
import { getSupabase } from "@/lib/db/supabase";
import { safeTimeZone } from "@/lib/calendar/agenda";
import { isYmd } from "@/lib/intelligence/start-date";
import { DEFAULT_PLAN_HOUR, cleanGuide, type DayGuide, type PlanEmailStatus } from "./plan";

const TABLE = "plan_emails";
const COLUMNS = "user_id, session_id, company, steps, next_step, time_zone, send_hour, status, last_sent_on";

interface Row {
  user_id: string;
  session_id: string;
  company: string;
  steps: unknown;
  next_step: number;
  time_zone: string;
  send_hour: number;
  status: string;
  last_sent_on: string | null;
}

export interface StoredPlanEmail {
  userId: string;
  sessionId: string;
  company: string;
  steps: string[];
  /** How to do each step (same order as steps); null where there isn't one yet */
  guides: (DayGuide | null)[];
  /** Each step's real date, for a plan whose founder chose when to start; empty for the others */
  dates: (string | null)[];
  /** Index of the next step to send */
  nextStep: number;
  timeZone: string;
  sendHour: number;
  status: "active" | "done";
  lastSentOn: string | null;
}

/**
 * The steps column: one item per day, { text, guide } since the day guides (plus `date` since
 * 2026-12-22, for a plan with a start date), or just the text for plans started before them.
 */
function readSteps(value: unknown): { steps: string[]; guides: (DayGuide | null)[]; dates: (string | null)[] } {
  const steps: string[] = [];
  const guides: (DayGuide | null)[] = [];
  const dates: (string | null)[] = [];
  for (const item of Array.isArray(value) ? value : []) {
    if (typeof item === "string") {
      steps.push(item);
      guides.push(null);
      dates.push(null);
    } else if (item && typeof item === "object" && typeof (item as { text?: unknown }).text === "string") {
      const date = (item as { date?: unknown }).date;
      steps.push((item as { text: string }).text);
      guides.push(cleanGuide((item as { guide?: unknown }).guide));
      dates.push(isYmd(date) ? date : null);
    }
  }
  return { steps, guides, dates: dates.some(Boolean) ? dates : [] };
}

const writeSteps = (steps: string[], guides?: (DayGuide | null)[], dates?: (string | null)[]) =>
  steps.map((text, i) => ({ text, guide: guides?.[i] ?? null, ...(dates?.[i] ? { date: dates[i] } : {}) }));

function toStored(row: Row): StoredPlanEmail {
  return {
    userId: row.user_id,
    sessionId: row.session_id,
    company: row.company,
    ...readSteps(row.steps),
    nextStep: row.next_step ?? 0,
    timeZone: safeTimeZone(row.time_zone),
    sendHour: row.send_hour ?? DEFAULT_PLAN_HOUR,
    status: row.status === "done" ? "done" : "active",
    lastSentOn: row.last_sent_on,
  };
}

export function toStatus(stored: StoredPlanEmail): PlanEmailStatus {
  return {
    sessionId: stored.sessionId,
    company: stored.company,
    totalSteps: stored.steps.length,
    sentSteps: Math.min(stored.nextStep, stored.steps.length),
    sendHour: stored.sendHour,
    timeZone: stored.timeZone,
    status: stored.status,
    ...(stored.dates[stored.nextStep] ? { nextOn: stored.dates[stored.nextStep]! } : {}),
  };
}

let warnedMissingTable = false;

function logError(action: string, error: { code?: string; message: string }) {
  // PGRST205 / 42P01: the table isn't there yet.
  if (error.code === "PGRST205" || error.code === "42P01") {
    if (!warnedMissingTable) {
      console.warn("[Plan email] Table plan_emails is missing. Run supabase/migrations/013_plan_emails.sql in the Supabase SQL Editor.");
      warnedMissingTable = true;
    }
    return;
  }
  console.error(`[Plan email] ${action} failed:`, error.message);
}

// Read on every analysis page and in Settings, changed about once a day. Every change below drops it.
const found = sharedCache<StoredPlanEmail | null | undefined>("plan-emails", { ttlMs: 5 * 60_000, keep: (plan) => plan !== undefined });

/** Runs a change to some people's rows, forgetting what was read about them before and after it. */
async function changing<T>(userIds: string[], change: () => PromiseLike<T>): Promise<T> {
  userIds.forEach(found.drop);
  try {
    return await change();
  } finally {
    userIds.forEach(found.drop);
  }
}

/** The person's plan email, null if they have none, or undefined if the table can't be read. */
export function findPlanEmail(userId: string): Promise<StoredPlanEmail | null | undefined> {
  return found.read(userId, () => readPlanEmail(userId));
}

async function readPlanEmail(userId: string): Promise<StoredPlanEmail | null | undefined> {
  const db = getSupabase();
  if (!db) return undefined;
  const { data, error } = await db.from(TABLE).select(COLUMNS).eq("user_id", userId).maybeSingle();
  if (error) {
    logError("Reading a plan email", error);
    return undefined;
  }
  return data ? toStored(data as Row) : null;
}

/** Start (or restart, from another analysis) one person's plan emails at step 1 (or the first step from today, for a plan with dates). */
export async function savePlanEmail(input: {
  userId: string;
  sessionId: string;
  company: string;
  steps: string[];
  guides?: (DayGuide | null)[] | null;
  dates?: string[];
  nextStep?: number;
  timeZone: string;
  sendHour: number;
}): Promise<StoredPlanEmail | null> {
  const db = getSupabase();
  if (!db) return null;
  const { data, error } = await changing([input.userId], () =>
    db
      .from(TABLE)
      .upsert(
        {
          user_id: input.userId,
          session_id: input.sessionId,
          company: input.company,
          steps: writeSteps(input.steps, input.guides ?? undefined, input.dates),
          next_step: input.nextStep ?? 0,
          time_zone: input.timeZone,
          send_hour: input.sendHour,
          status: "active",
          last_sent_on: null,
          last_sent_at: null,
          last_error: null,
          updated_at: new Date().toISOString(),
        },
        { onConflict: "user_id" }
      )
      .select(COLUMNS)
      .single()
  );
  if (error) logError("Saving a plan email", error);
  return data ? toStored(data as Row) : null;
}

/** Day guides written after the plan started. Only lands if it's still the same plan. */
export async function saveGuides(userId: string, sessionId: string, steps: string[], guides: (DayGuide | null)[], dates?: (string | null)[]) {
  const db = getSupabase();
  if (!db) return;
  const { error } = await changing([userId], () =>
    db
      .from(TABLE)
      .update({ steps: writeSteps(steps, guides, dates), updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .eq("session_id", sessionId)
  );
  if (error) logError("Saving day guides", error);
}

/** What deciding who's due needs. The steps and guides (most of a row) are read only when one is sent. */
export interface PlanSchedule {
  userId: string;
  timeZone: string;
  sendHour: number;
  lastSentOn: string | null;
}

export async function listActivePlanEmails(): Promise<PlanSchedule[]> {
  const db = getSupabase();
  if (!db) return [];
  const { data, error } = await db.from(TABLE).select("user_id, time_zone, send_hour, last_sent_on").eq("status", "active");
  if (error) {
    logError("Listing plan emails", error);
    return [];
  }
  return (data as Pick<Row, "user_id" | "time_zone" | "send_hour" | "last_sent_on">[]).map((row) => ({
    userId: row.user_id,
    timeZone: safeTimeZone(row.time_zone),
    sendHour: row.send_hour ?? DEFAULT_PLAN_HOUR,
    lastSentOn: row.last_sent_on,
  }));
}

/**
 * Take today's send for these people, so two overlapping runs can't both send it. Returns the
 * plans this run got, ready to send: one query to claim and read them all.
 */
export async function claimPlanSends(userIds: string[], date: string): Promise<StoredPlanEmail[]> {
  const db = getSupabase();
  if (!db || !userIds.length) return [];
  const { data, error } = await changing(userIds, () =>
    db
      .from(TABLE)
      .update({ last_sent_on: date })
      .in("user_id", userIds)
      .eq("status", "active")
      .or(`last_sent_on.is.null,last_sent_on.neq.${date}`)
      .select(COLUMNS)
  );
  if (error) logError("Claiming sends", error);
  return ((data ?? []) as Row[]).map(toStored);
}

/** After a step went out: move to the next one, or finish. People at the same step are saved together. */
export async function recordPlansSent(userIds: string[], result: { nextStep: number; done: boolean; date: string }) {
  const db = getSupabase();
  if (!db || !userIds.length) return;
  const now = new Date().toISOString();
  const { error } = await changing(userIds, () =>
    db
      .from(TABLE)
      .update({
        next_step: result.nextStep,
        status: result.done ? "done" : "active",
        last_sent_on: result.date,
        last_sent_at: now,
        last_error: null,
        updated_at: now,
      })
      .in("user_id", userIds)
  );
  if (error) logError("Recording a send", error);
}

/** A send failed: hand the day back so the next check tries again. */
export async function recordPlanFailed(userId: string, message: string, previousDate: string | null) {
  const db = getSupabase();
  if (!db) return;
  const { error } = await changing([userId], () =>
    db
      .from(TABLE)
      .update({ last_sent_on: previousDate, last_error: message.slice(0, 500), updated_at: new Date().toISOString() })
      .eq("user_id", userId)
  );
  if (error) logError("Recording a failed send", error);
}

/** A new send time. Null if they have no plan email (or the table can't be reached). */
export async function updatePlanHour(userId: string, sendHour: number): Promise<StoredPlanEmail | null> {
  const db = getSupabase();
  if (!db) return null;
  const { data, error } = await changing([userId], () =>
    db
      .from(TABLE)
      .update({ send_hour: sendHour, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .select(COLUMNS)
      .maybeSingle()
  );
  if (error) logError("Changing the send time", error);
  return data ? toStored(data as Row) : null;
}

export async function deletePlanEmail(userId: string): Promise<boolean> {
  const db = getSupabase();
  if (!db) return false;
  const { error } = await changing([userId], () => db.from(TABLE).delete().eq("user_id", userId));
  if (error) logError("Stopping plan emails", error);
  return !error;
}
