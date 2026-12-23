/**
 * GET /oauth/callback
 *
 * Google sends people back here after its consent page. This exact URL is the redirect URI
 * registered on the OAuth client in Google Cloud (GOOGLE_CALENDAR_REDIRECT_URI). Two things start
 * a sign-in, and the cookie says which:
 * - Google Calendar (/api/calendar/connect): stores the connection, back to Settings with ?calendar=<result>.
 * - A Google Sheet (/api/intelligence/sheet): makes the sheet and opens it. If that didn't work, back to
 *   the analysis with ?sheet=<why>.
 */

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { canUseSession } from "@/lib/auth/session-access";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { GoogleApiError } from "@/lib/calendar/google";
import { OAUTH_COOKIE, decodeOAuthCookie, oauthCookieOptions, sameState, type OAuthCookie } from "@/lib/calendar/oauth-cookie";
import { connectWithCode } from "@/lib/calendar/service";
import { sheetFromCode } from "@/lib/google-sheets";
import { getSession } from "@/lib/intelligence/store";

export async function GET(request: NextRequest) {
  const saved = decodeOAuthCookie(request.cookies.get(OAUTH_COOKIE)?.value);
  const back = await checkReturn(request, saved);
  const next = saved?.sheet ? await finishSheet(back, saved.sheet) : `/profile?calendar=${await finishConnection(back)}#settings-calendar`;
  (await cookies()).set(OAUTH_COOKIE, "", oauthCookieOptions(0));
  // A plain path, for the reason in src/app/auth/callback/route.ts (or the new sheet's own address)
  redirect(next);
}

type Return = { code: string; verifier: string; userId: string } | { problem: "denied" | "error" | "expired" };

/** Google's one-time code, if the person who started this came back with the state we gave them. */
async function checkReturn(request: NextRequest, saved: OAuthCookie | null): Promise<Return> {
  const { searchParams } = request.nextUrl;

  // Cancelled on Google's page, or Google refused (e.g. the account isn't a test user yet).
  const googleError = searchParams.get("error");
  if (googleError) return { problem: googleError === "access_denied" ? "denied" : "error" };

  const code = searchParams.get("code");
  const state = searchParams.get("state");
  if (!saved || !code || !state || !sameState(saved.state, state)) return { problem: "expired" };

  // Only the person who started it can finish it.
  const claims = await getSignedInClaims();
  if (!claims || claims.userId !== saved.userId) return { problem: "expired" };
  return { code, verifier: saved.verifier, userId: claims.userId };
}

/** How connecting the calendar went, as Settings reads it from ?calendar=. */
async function finishConnection(back: Return): Promise<string> {
  if ("problem" in back) return back.problem;
  try {
    return await connectWithCode(back.userId, back.code, back.verifier);
  } catch (error) {
    const detail = error instanceof GoogleApiError ? `${error.reason}: ${error.message}` : String(error);
    console.error("[Calendar] Finishing the Google connection failed:", detail);
    return "error";
  }
}

/** Where the new sheet is, or the analysis with why there isn't one. */
async function finishSheet(back: Return, { sessionId, strategyId }: NonNullable<OAuthCookie["sheet"]>): Promise<string> {
  const analysis = (problem: string) => `/intelligence?session=${encodeURIComponent(sessionId)}&sheet=${problem}`;
  if ("problem" in back) return analysis(back.problem);
  const session = await getSession(sessionId);
  if (!session || !(await canUseSession(session))) return analysis("error");
  const made = await sheetFromCode(session, strategyId, back.code, back.verifier);
  return "url" in made ? made.url : analysis(made.problem);
}
