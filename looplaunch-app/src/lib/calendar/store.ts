/**
 * The calendar_connections table (supabase/migrations/012_google_calendar.sql), read and written
 * with the service key only: row level security has no policies, so no browser can reach the tokens.
 */

import { sharedCache } from "@/lib/cache/shared-cache";
import { getSupabase } from "@/lib/db/supabase";
import { DEFAULT_SEND_HOUR, safeTimeZone } from "./agenda";
import type { AgendaChannel, CalendarConnection, ConnectionStatus } from "./types";

const TABLE = "calendar_connections";

interface Row {
  user_id: string;
  google_email: string | null;
  refresh_token: string;
  time_zone: string;
  send_hour: number;
  channel: AgendaChannel;
  whatsapp: string | null;
  status: ConnectionStatus;
  last_sent_on: string | null;
}

const COLUMNS = "user_id, google_email, time_zone, send_hour, channel, whatsapp, status, last_sent_on";

/** A connection plus what only the server may see: whose it is and the encrypted refresh token. */
export interface StoredConnection extends CalendarConnection {
  userId: string;
  encryptedToken: string;
}

function toConnection(row: Omit<Row, "refresh_token">): CalendarConnection {
  return {
    googleEmail: row.google_email,
    timeZone: safeTimeZone(row.time_zone),
    sendHour: row.send_hour ?? DEFAULT_SEND_HOUR,
    channel: row.channel === "whatsapp" ? "whatsapp" : "email",
    whatsapp: row.whatsapp,
    status: row.status === "reconnect" ? "reconnect" : "active",
    lastSentOn: row.last_sent_on,
  };
}

function toStored(row: Row): StoredConnection {
  return { ...toConnection(row), userId: row.user_id, encryptedToken: row.refresh_token };
}

let warnedMissingTable = false;

function logError(action: string, error: { code?: string; message: string }) {
  // PGRST205 / 42P01: the table isn't there yet.
  if (error.code === "PGRST205" || error.code === "42P01") {
    if (!warnedMissingTable) {
      console.warn("[Calendar] Table calendar_connections is missing. Run supabase/migrations/012_google_calendar.sql in the Supabase SQL Editor.");
      warnedMissingTable = true;
    }
    return;
  }
  console.error(`[Calendar] ${action} failed:`, error.message);
}

// Read whenever Settings opens, changed about once a day. Every change below drops it.
const found = sharedCache<CalendarConnection | null | undefined>("calendar-connections", { ttlMs: 5 * 60_000, keep: (connection) => connection !== undefined });

/** Runs a change to some people's rows, forgetting what was read about them before and after it. */
async function changing<T>(userIds: string[], change: () => PromiseLike<T>): Promise<T> {
  userIds.forEach(found.drop);
  try {
    return await change();
  } finally {
    userIds.forEach(found.drop);
  }
}

/** The person's connection, null if they have none, or undefined if the database can't be read. */
export function findConnection(userId: string): Promise<CalendarConnection | null | undefined> {
  return found.read(userId, () => readConnection(userId));
}

async function readConnection(userId: string): Promise<CalendarConnection | null | undefined> {
  const db = getSupabase();
  if (!db) return undefined;
  const { data, error } = await db.from(TABLE).select(COLUMNS).eq("user_id", userId).maybeSingle();
  if (error) {
    logError("Reading a connection", error);
    return undefined;
  }
  return data ? toConnection(data as Omit<Row, "refresh_token">) : null;
}

export async function findStoredConnection(userId: string): Promise<StoredConnection | null> {
  const db = getSupabase();
  if (!db) return null;
  const { data, error } = await db.from(TABLE).select(`${COLUMNS}, refresh_token`).eq("user_id", userId).maybeSingle();
  if (error) logError("Reading a connection", error);
  return data ? toStored(data as Row) : null;
}

/** Everyone whose agenda might be due, without their tokens. The time check happens in code, per time zone. */
export async function listActiveConnections(): Promise<(CalendarConnection & { userId: string })[]> {
  const db = getSupabase();
  if (!db) return [];
  const { data, error } = await db.from(TABLE).select(COLUMNS).eq("status", "active");
  if (error) {
    logError("Listing connections", error);
    return [];
  }
  return (data as Omit<Row, "refresh_token">[]).map((row) => ({ ...toConnection(row), userId: row.user_id }));
}

/**
 * Save a new or renewed connection. A reconnect keeps the person's send time, channel and number,
 * because only the columns given here change.
 */
export async function saveConnection(input: {
  userId: string;
  googleEmail: string | null;
  encryptedToken: string;
  scopes: string;
  timeZone: string;
}): Promise<boolean> {
  const db = getSupabase();
  if (!db) return false;
  const { error } = await changing([input.userId], () =>
    db.from(TABLE).upsert(
      {
        user_id: input.userId,
        google_email: input.googleEmail,
        refresh_token: input.encryptedToken,
        scopes: input.scopes,
        time_zone: input.timeZone,
        status: "active",
        last_error: null,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" }
    )
  );
  if (error) logError("Saving a connection", error);
  return !error;
}

export async function updatePreferences(
  userId: string,
  prefs: { sendHour: number; channel: AgendaChannel; whatsapp: string | null }
): Promise<CalendarConnection | null> {
  const db = getSupabase();
  if (!db) return null;
  const { data, error } = await changing([userId], () =>
    db
      .from(TABLE)
      .update({ send_hour: prefs.sendHour, channel: prefs.channel, whatsapp: prefs.whatsapp, updated_at: new Date().toISOString() })
      .eq("user_id", userId)
      .select(COLUMNS)
      .maybeSingle()
  );
  if (error) logError("Saving preferences", error);
  return data ? toConnection(data as Omit<Row, "refresh_token">) : null;
}

export async function deleteConnection(userId: string): Promise<boolean> {
  const db = getSupabase();
  if (!db) return false;
  const { error } = await changing([userId], () => db.from(TABLE).delete().eq("user_id", userId));
  if (error) logError("Deleting a connection", error);
  return !error;
}

/**
 * Take today's send for these people, so two overlapping cron runs can't both send it. Returns
 * the connections this run got: one query to claim and read them all.
 */
export async function claimDailySends(userIds: string[], date: string): Promise<StoredConnection[]> {
  const db = getSupabase();
  if (!db || !userIds.length) return [];
  const { data, error } = await changing(userIds, () =>
    db
      .from(TABLE)
      .update({ last_sent_on: date })
      .in("user_id", userIds)
      .eq("status", "active")
      .or(`last_sent_on.is.null,last_sent_on.neq.${date}`)
      .select(`${COLUMNS}, refresh_token`)
  );
  if (error) logError("Claiming sends", error);
  return ((data ?? []) as Row[]).map(toStored);
}

/** After the sends that worked, all together. */
export async function recordSent(userIds: string[]) {
  const db = getSupabase();
  if (!db || !userIds.length) return;
  const now = new Date().toISOString();
  const { error } = await changing(userIds, () => db.from(TABLE).update({ last_sent_at: now, last_error: null, updated_at: now }).in("user_id", userIds));
  if (error) logError("Recording a send", error);
}

/** A send that didn't go out: hand the day back so the next run tries again. */
export async function recordNotSent(userId: string, reason: string, previousDate: string | null) {
  const db = getSupabase();
  if (!db) return;
  const { error } = await changing([userId], () =>
    db.from(TABLE).update({ last_sent_on: previousDate, last_error: reason.slice(0, 500), updated_at: new Date().toISOString() }).eq("user_id", userId)
  );
  if (error) logError("Recording a send", error);
}

/** Google won't accept the token any more: stop sending until the person connects again. */
export async function markNeedsReconnect(userId: string, reason: string) {
  const db = getSupabase();
  if (!db) return;
  const { error } = await changing([userId], () =>
    db
      .from(TABLE)
      .update({ status: "reconnect", last_error: reason.slice(0, 500), updated_at: new Date().toISOString() })
      .eq("user_id", userId)
  );
  if (error) logError("Marking a connection for reconnect", error);
}
