/**
 * GET /api/intelligence/sheet?session=<analysis>&strategy=<its answer>
 *
 * "Google Sheets" in the Download menu, opened in a new tab. Sends the signed-in person to Google's
 * consent page; Google sends them back to /oauth/callback, which makes the sheet and opens it.
 */

import { redirect } from "next/navigation";
import { NextResponse, type NextRequest } from "next/server";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { canUseApp } from "@/lib/auth/team";
import { googleClient } from "@/lib/calendar/config";
import { buildAuthUrl, randomToken } from "@/lib/calendar/google";
import { OAUTH_COOKIE, encodeOAuthCookie, oauthCookieOptions } from "@/lib/calendar/oauth-cookie";
import { DRIVE_FILE_SCOPE, sheetsReady } from "@/lib/google-sheets";

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const sheet = { sessionId: searchParams.get("session") ?? "", strategyId: searchParams.get("strategy") ?? "" };
  // Plain paths, for the reason in src/app/auth/callback/route.ts
  const analysis = `/intelligence?session=${encodeURIComponent(sheet.sessionId)}`;

  const claims = await getSignedInClaims();
  if (!claims) redirect(`/login?next=${encodeURIComponent(analysis)}`);
  if (!canUseApp(claims.email)) redirect("/");

  const client = googleClient();
  if (!client || !sheetsReady()) redirect(`${analysis}&sheet=unavailable`);

  const state = randomToken();
  const verifier = randomToken(48);
  const response = NextResponse.redirect(buildAuthUrl(client, { state, codeVerifier: verifier, scopes: [DRIVE_FILE_SCOPE], once: true }));
  response.cookies.set(OAUTH_COOKIE, encodeOAuthCookie({ state, verifier, userId: claims.userId, sheet }), oauthCookieOptions());
  return response;
}
