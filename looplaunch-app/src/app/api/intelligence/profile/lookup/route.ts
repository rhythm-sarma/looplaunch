/**
 * POST /api/intelligence/profile/lookup   { username }
 *
 * Finds a public Instagram profile from what the founder typed ("nike", "@nike", a profile link), for
 * the profile score's "Is this you?" card: name, bio, counts and picture. No AI: the score is only
 * written after they say yes, so a typo never costs an AI call or scores someone else.
 * How the profile is read, and what it can cost: src/lib/intelligence/instagram-lookup.ts.
 * Since 23 Dec 2026 the page has no username box: the handle is read off a screenshot and looked up
 * by ../read. This route stays for looking up a typed username.
 *
 * 200 { profile }   404 { error, reason: "notFound" }   503 { error, reason: "blocked" }
 * 400 { error, reason: "invalid" }
 */

import { NextResponse } from "next/server";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { findInstagramProfile } from "@/lib/intelligence/instagram-lookup";
import { normaliseHandle } from "@/lib/intelligence/instagram-profile";
import { LIMITS, rejectIfTooMany, takeToken } from "@/lib/security/rate-limit";
import { readJson } from "@/lib/security/request-body";

const INVALID_HANDLE = "That doesn't look like an Instagram username. It's letters, numbers, dots and underscores.";

export async function POST(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;
  const claims = await getSignedInClaims();
  if (!claims) return NextResponse.json({ error: "Log in to find your profile.", loginRequired: true }, { status: 401 });

  const body = await readJson(request, 4 * 1024);
  const handle = normaliseHandle(body.username);
  if (!handle) return NextResponse.json({ error: INVALID_HANDLE, reason: "invalid" }, { status: 400 });

  const limited = rejectIfTooMany(request, "instagram", claims.userId);
  if (limited) return limited;

  const found = await findInstagramProfile(handle, {
    serpApiKey: process.env.SERPAPI_API_KEY,
    mayUseGoogle: () => takeToken(`instagramGoogle:user:${claims.userId}`, LIMITS.instagramGoogle).ok,
  });
  if (found.ok) return NextResponse.json({ profile: found.profile });
  return NextResponse.json({ error: found.message, reason: found.reason }, { status: found.reason === "notFound" ? 404 : 503 });
}
