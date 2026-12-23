/**
 * "Google Sheets" in the Download menu: the workbook of the Excel download, made into a Google Sheet
 * in the person's own Google Drive. Google converts it, so both always hold the same.
 *
 * /api/intelligence/sheet sends them to Google's consent page, and /oauth/callback makes the sheet when
 * they come back. The permission (drive.file) only covers files this app created. It's used once and
 * never stored. Google doesn't ask for a verification for it, unlike the calendar's.
 */

import { googleClient } from "@/lib/calendar/config";
import { GoogleApiError, apiError, exchangeCode, hasScope, randomToken } from "@/lib/calendar/google";
import { buildContentWorkbook, XLSX_TYPE } from "@/lib/intelligence/content-sheet";
import { contentWeeks } from "@/lib/intelligence/content-weeks";
import { humanizeMessage } from "@/lib/intelligence/humanize";
import { strategyAnswers } from "@/lib/intelligence/plan";
import type { IntelligenceSession } from "@/lib/intelligence/types";

export const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const UPLOAD_URL = "https://www.googleapis.com/upload/drive/v3/files";
const SHEET_TYPE = "application/vnd.google-apps.spreadsheet";

/** Shows "Coming soon" until GOOGLE_SHEETS_LAUNCH=on and the Google client is set (.env.example says what to do first). */
export function sheetsReady(): boolean {
  return process.env.GOOGLE_SHEETS_LAUNCH?.trim().toLowerCase() === "on" && Boolean(googleClient());
}

/** Creates a Google Sheet from an .xlsx file. Returns its address. */
export async function createGoogleSheet(accessToken: string, name: string, xlsx: Uint8Array): Promise<string> {
  const boundary = randomToken();
  const part = (type: string) => `--${boundary}\r\nContent-Type: ${type}\r\n\r\n`;
  const res = await fetch(`${UPLOAD_URL}?${new URLSearchParams({ uploadType: "multipart", fields: "id,owners(emailAddress)" })}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": `multipart/related; boundary=${boundary}` },
    body: Buffer.concat([
      Buffer.from(`${part("application/json; charset=UTF-8")}${JSON.stringify({ name, mimeType: SHEET_TYPE })}\r\n${part(XLSX_TYPE)}`),
      xlsx,
      Buffer.from(`\r\n--${boundary}--`),
    ]),
    cache: "no-store",
    signal: AbortSignal.timeout(45_000),
  });
  if (!res.ok) throw await apiError(res, "Google Drive didn't make the sheet");
  const file = (await res.json()) as { id?: string; owners?: { emailAddress?: string }[] };
  if (!file.id) throw new Error("Google Drive didn't say where the sheet is");
  const url = new URL(`https://docs.google.com/spreadsheets/d/${encodeURIComponent(file.id)}/edit`);
  // People signed in to several Google accounts: open it as the one it was made in
  const owner = file.owners?.[0]?.emailAddress;
  if (owner) url.searchParams.set("authuser", owner);
  return url.href;
}

/** Why there's no sheet, as the analysis page reads it from ?sheet= (workspace/sheet-notice.ts). */
export type SheetProblem = "denied" | "permission" | "expired" | "api_disabled" | "unavailable" | "error";

/** Swaps Google's code for access, then makes the sheet: every week of the strategy, like the Excel file. */
export async function sheetFromCode(session: IntelligenceSession, strategyId: string, code: string, verifier: string): Promise<{ url: string } | { problem: SheetProblem }> {
  const client = googleClient();
  if (!client || !sheetsReady()) return { problem: "unavailable" };

  // The way the page shows them (the status route): an answer it couldn't name is the newest strategy
  const messages = (session.messages ?? []).map(humanizeMessage);
  const strategy = messages.find((m) => m.id === strategyId && m.role === "assistant") ?? strategyAnswers(messages).at(-1)?.message;
  if (!strategy) return { problem: "error" };

  try {
    const { accessToken, scope } = await exchangeCode(client, code, verifier);
    if (!hasScope(scope, DRIVE_FILE_SCOPE)) return { problem: "permission" };
    const company = session.onboardingInput?.companyName || session.companyIntelligence?.name || "Company";
    const workbook = await buildContentWorkbook(contentWeeks(messages, strategy), company);
    return { url: await createGoogleSheet(accessToken, `${company} weekly plan`, workbook) };
  } catch (error) {
    console.error("[Google Sheets] Couldn't make the sheet:", error instanceof Error ? error.message : String(error));
    return { problem: error instanceof GoogleApiError && error.apiDisabled ? "api_disabled" : "error" };
  }
}
