/**
 * The daily agenda put together: what Settings shows, finishing a connection, reading today's
 * events, the test send, the morning send for everyone, and disconnecting.
 */

import { groupBy, inBatches } from "@/lib/email/batches";
import { accountEmails } from "@/lib/email/brevo";
import { agendaItems, agendaText, dayWindow, isDue, safeTimeZone, type Agenda } from "./agenda";
import { calendarFeatures, googleClient, manageUrl } from "./config";
import { decryptToken, encryptToken, tokenKeyFromEnv } from "./crypto";
import { deliverAgenda, type Delivery } from "./deliver";
import {
  GoogleApiError,
  emailFromIdToken,
  exchangeCode,
  fetchCalendarTimeZone,
  fetchEventsBetween,
  hasCalendarScope,
  refreshAccessToken,
  revokeToken,
} from "./google";
import {
  claimDailySends,
  deleteConnection,
  findConnection,
  findStoredConnection,
  listActiveConnections,
  markNeedsReconnect,
  recordNotSent,
  recordSent,
  saveConnection,
  type StoredConnection,
} from "./store";
import type { CalendarSettingsData } from "./types";

const message = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** For the Settings page. Not available until the server has its Google keys and the table exists. */
export async function getCalendarSettings(userId: string): Promise<CalendarSettingsData> {
  const features = calendarFeatures();
  if (!features.connect) return { available: false, channels: features.channels, connection: null };
  const connection = await findConnection(userId);
  return { available: connection !== undefined, channels: features.channels, connection: connection ?? null };
}

export type ConnectResult = "connected" | "permission" | "api_disabled" | "unavailable" | "error";

/** Finish connecting: swap Google's code for tokens, check calendar access was granted, store the token encrypted. */
export async function connectWithCode(userId: string, code: string, codeVerifier: string): Promise<ConnectResult> {
  const client = googleClient();
  const key = tokenKeyFromEnv();
  if (!client || !key) return "unavailable";

  const tokens = await exchangeCode(client, code, codeVerifier);
  if (!hasCalendarScope(tokens.scope)) {
    // Calendar access was unticked on Google's page, so there's nothing worth keeping.
    await revokeToken(tokens.refreshToken ?? tokens.accessToken);
    return "permission";
  }
  if (!tokens.refreshToken) return "error";

  let timeZone: string;
  try {
    timeZone = safeTimeZone(await fetchCalendarTimeZone(tokens.accessToken));
  } catch (error) {
    if (error instanceof GoogleApiError && error.apiDisabled) {
      console.error("[Calendar] The Google Calendar API is off in the Google Cloud project:", error.message);
      return "api_disabled";
    }
    console.warn("[Calendar] Couldn't read the calendar's time zone, using UTC:", message(error));
    timeZone = "UTC";
  }

  const saved = await saveConnection({
    userId,
    googleEmail: emailFromIdToken(tokens.idToken),
    encryptedToken: encryptToken(tokens.refreshToken, key),
    scopes: tokens.scope,
    timeZone,
  });
  return saved ? "connected" : "error";
}

/** Today's agenda for one connection: a fresh access token, then the day's events in its time zone. */
export async function buildTodaysAgenda(connection: Pick<StoredConnection, "encryptedToken" | "timeZone">, now = new Date()): Promise<Agenda> {
  const client = googleClient();
  const key = tokenKeyFromEnv();
  if (!client || !key) throw new Error("Google Calendar isn't set up on this server.");

  let refreshToken: string;
  try {
    refreshToken = decryptToken(connection.encryptedToken, key);
  } catch {
    // CALENDAR_TOKEN_KEY changed since this was saved: the only way back is connecting again.
    throw new GoogleApiError("The stored token can't be decrypted with the current CALENDAR_TOKEN_KEY.", 401, "undecryptable");
  }

  const accessToken = await refreshAccessToken(client, refreshToken);
  const day = dayWindow(connection.timeZone, now);
  const events = await fetchEventsBetween(accessToken, day.timeMin, day.timeMax, connection.timeZone);
  return { date: day.date, dateLabel: day.dateLabel, items: agendaItems(events, day, connection.timeZone) };
}

export type TestSendResult =
  | { ok: true; preview: string; delivery: Delivery }
  | { ok: false; error: "not_connected" | "reconnect" | "setup" | "failed"; message: string; preview?: string };

/** "Send a test now" in Settings: today's agenda, sent by the person's chosen channel, plus a preview of it. */
export async function sendTestAgenda(userId: string, accountEmail: string | null): Promise<TestSendResult> {
  const stored = await findStoredConnection(userId);
  if (!stored) return { ok: false, error: "not_connected", message: "Connect Google Calendar first." };

  let agenda: Agenda;
  try {
    agenda = await buildTodaysAgenda(stored);
  } catch (error) {
    if (error instanceof GoogleApiError && error.needsReconnect) {
      await markNeedsReconnect(userId, error.message);
      return { ok: false, error: "reconnect", message: "Google isn't letting Loop Launch read your calendar any more. Please connect it again." };
    }
    if (error instanceof GoogleApiError && error.apiDisabled) {
      console.error("[Calendar] The Google Calendar API is off in the Google Cloud project:", error.message);
      return { ok: false, error: "setup", message: "The Google Calendar API is switched off for this app in Google Cloud." };
    }
    console.error("[Calendar] Reading today's events failed:", message(error));
    return { ok: false, error: "failed", message: "Couldn't read your calendar just now. Please try again in a minute." };
  }

  const preview = agendaText(agenda, manageUrl());
  try {
    const delivery = await deliverAgenda({ channel: stored.channel, email: accountEmail, whatsapp: stored.whatsapp }, agenda);
    return { ok: true, preview, delivery };
  } catch (error) {
    console.error(`[Calendar] Sending a test by ${stored.channel} failed:`, message(error));
    return { ok: false, error: "failed", message: `Your agenda is ready, but sending it by ${stored.channel} failed.`, preview };
  }
}

export interface DailyRunSummary {
  connections: number;
  due: number;
  sent: number;
  notSent: number;
  failed: number;
  reconnect: number;
}

/**
 * The morning send, run every hour by a scheduler: each person whose chosen hour has come in their
 * own time zone gets today's agenda once. People go a batch at a time (lib/email/batches.ts), so
 * the number of queries grows with the batches, not with the people.
 */
export async function runDailyAgendas(now = new Date()): Promise<DailyRunSummary> {
  const people = await listActiveConnections();
  const summary: DailyRunSummary = { connections: people.length, due: 0, sent: 0, notSent: 0, failed: 0, reconnect: 0 };

  const due = people.flatMap((person) => {
    const { due: isNow, date } = isDue(person, now);
    return isNow ? [{ ...person, date }] : [];
  });
  summary.due = due.length;

  // Today's date depends on the time zone, so each batch is people who share it.
  for (const batch of groupBy(due, (p) => p.date).flatMap((sameDay) => inBatches(sameDay))) {
    // Another run may have taken some of them a moment ago.
    const connections = await claimDailySends(batch.map((p) => p.userId), batch[0].date);
    const emails = await accountEmails(connections.filter((c) => c.channel === "email").map((c) => c.userId));
    const before = new Map(batch.map((p) => [p.userId, p.lastSentOn]));
    const sent: string[] = [];

    await Promise.all(
      connections.map(async (connection) => {
        const previousDate = before.get(connection.userId) ?? null;
        try {
          const agenda = await buildTodaysAgenda(connection, now);
          const delivery = await deliverAgenda(
            { channel: connection.channel, email: emails.get(connection.userId) ?? null, whatsapp: connection.whatsapp },
            agenda
          );
          if (delivery.delivered) {
            sent.push(connection.userId);
            summary.sent++;
          } else {
            await recordNotSent(connection.userId, delivery.reason, previousDate);
            summary.notSent++;
          }
        } catch (error) {
          if (error instanceof GoogleApiError && error.needsReconnect) {
            await markNeedsReconnect(connection.userId, error.message);
            summary.reconnect++;
          } else {
            console.error("[Calendar] Daily agenda failed for one person:", message(error));
            await recordNotSent(connection.userId, message(error), previousDate);
            summary.failed++;
          }
        }
      })
    );
    await recordSent(sent);
  }
  return summary;
}

/** Disconnect: forget the token here, then ask Google to revoke it. Also used when an account is deleted. */
export async function disconnectCalendar(userId: string): Promise<boolean> {
  const stored = await findStoredConnection(userId);
  if (!stored) return true;
  if (!(await deleteConnection(userId))) return false;

  const key = tokenKeyFromEnv();
  if (key) {
    try {
      await revokeToken(decryptToken(stored.encryptedToken, key));
    } catch {
      // The row is gone either way; the person can also remove access at myaccount.google.com/permissions.
    }
  }
  return true;
}
