/**
 * POST /api/intelligence/profile/read  (multipart form)
 *   images   the top of their profile screenshots: the page stacks them into one small image
 *            (up to 2 images, when the browser couldn't draw them, like HEIC)
 *
 * The first step of the profile score. Loopy reads the @username off the screenshot, with whatever
 * else the top of the profile shows (one small AI call, no scoring), then that profile is looked up
 * on Instagram (instagram-lookup.ts), so the page can ask "Is this you?" before anything is scored.
 * The screenshot isn't kept; what it showed is remembered 15 minutes for the score (rememberSeen).
 *
 * 200 {}                                          no username could be read (the page offers "Score it anyway")
 * 200 { username, fullName?, seen, profile }      found on Instagram (or Google's copy of it)
 * 200 { username, fullName?, seen, problem }      read, but the lookup failed: problem is "notFound" or "blocked"
 * 503 { error }                                   the AI couldn't read it just now
 *
 * seen: the screenshot's name, bio, link, counts and where the photo is (instagram-profile.ts
 * ScreenDetails). The page shows those first and cuts the photo out of the image it sent.
 */

import { NextResponse } from "next/server";
import { readInstagramHandle } from "@/lib/ai/gemini";
import { NoAnswerError, isBusyError } from "@/lib/ai/model-fallback";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { findInstagramProfile, rememberSeen } from "@/lib/intelligence/instagram-lookup";
import { cleanHandleRead } from "@/lib/intelligence/instagram-profile";
import { AI_BUSY, settleWithin } from "@/lib/intelligence/still-writing";
import { LIMITS, rejectIfTooMany, takeToken } from "@/lib/security/rate-limit";
import { readForm } from "@/lib/security/request-body";

const MAX_IMAGES = 2;
/** The page sends a small JPEG; this only stops something unreasonable. */
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"]);
/** Reading a username takes a second or two. Past this, Google is having a busy spell: say so, rather than hold the page. */
const READ_WITHIN_MS = 45_000;

export async function POST(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;
  const claims = await getSignedInClaims();
  if (!claims) return NextResponse.json({ error: "Log in to score your profile.", loginRequired: true }, { status: 401 });

  const maxBytes = MAX_IMAGES * MAX_IMAGE_BYTES + 64 * 1024;
  if (Number(request.headers.get("content-length") || 0) > maxBytes) {
    return NextResponse.json({ error: "That screenshot is too large. Try a smaller one." }, { status: 413 });
  }
  let form: FormData;
  try {
    form = await readForm(request, maxBytes);
  } catch {
    return NextResponse.json({ error: "The upload didn't come through. Please try again." }, { status: 400 });
  }
  const files = form.getAll("images").filter((f): f is File => typeof f !== "string").slice(0, MAX_IMAGES);
  if (!files.length) return NextResponse.json({ error: "Add a screenshot of your profile." }, { status: 400 });
  for (const f of files) {
    if (!IMAGE_TYPES.has(f.type)) return NextResponse.json({ error: "Screenshots need to be PNG, JPEG, WebP or HEIC images." }, { status: 415 });
    if (f.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: "That screenshot is too large. Try a smaller one." }, { status: 413 });
  }

  const limited = rejectIfTooMany(request, "profileRead", claims.userId);
  if (limited) return limited;

  const images = await Promise.all(files.map(async (f) => ({ mimeType: f.type, data: Buffer.from(await f.arrayBuffer()).toString("base64") })));
  // Never rejects, so a read that finishes after the page was told "busy" can't go unhandled
  const reading = readInstagramHandle(images).then(
    (raw) => ({ ok: true as const, read: cleanHandleRead(raw, images.length) }),
    (error: unknown) => ({ ok: false as const, error })
  );
  const settled = await settleWithin(reading, READ_WITHIN_MS);
  if (!settled.done || !settled.value.ok) {
    const error = settled.done && !settled.value.ok ? settled.value.error : new NoAnswerError(`${READ_WITHIN_MS / 1000} s`);
    console.warn("[Profile] Couldn't read a username off a screenshot:", error instanceof Error ? error.message : error);
    const busy = isBusyError(error) || error instanceof NoAnswerError;
    return NextResponse.json({ error: busy ? AI_BUSY : "Loopy couldn't read your screenshot just now. Please try again in a moment.", retryable: true }, { status: 503 });
  }

  const { username, ...seen } = settled.value.read;
  if (!username) return NextResponse.json({});
  rememberSeen(claims.userId, username, seen);
  const found = await findInstagramProfile(username, {
    serpApiKey: process.env.SERPAPI_API_KEY,
    mayUseGoogle: () => takeToken(`instagramGoogle:user:${claims.userId}`, LIMITS.instagramGoogle).ok,
  });
  // The screenshot's name first, as everywhere on the card (instagram-profile.ts mergeProfile)
  return NextResponse.json(
    found.ok
      ? { username, fullName: seen.fullName ?? found.profile.fullName, seen, profile: found.profile }
      : { username, fullName: seen.fullName, seen, problem: found.reason }
  );
}
