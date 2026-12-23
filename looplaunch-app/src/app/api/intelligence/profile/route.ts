/**
 * POST /api/intelligence/profile  (multipart form)
 *   sessionId, messageId   the analysis and its strategy answer
 *   text                   optional: handle, name, bio, link, highlights, typed or pasted
 *   images                 optional: up to 2 screenshots of the profile (PNG, JPEG, WebP, HEIC)
 *   username               optional: the handle read off the screenshot (./read) and confirmed on the
 *                          "Is this you?" card; its public profile (kept 15 minutes) is scored too,
 *                          with what that screenshot showed on top (instagram-profile.ts profileForScoring)
 *
 * The Content tab's Instagram profile score: Loopy scores the profile out of 100 on 12 parts and
 * rewrites the ones that lose points (src/lib/intelligence/instagram.ts). One AI call, about
 * ₹0.5. The screenshots are read and dropped; only the score is saved, on the strategy answer,
 * with whose profile it is (the confirmed handle, or the one Loopy read off the screenshot).
 *
 * When Google's AI is slow, POST answers 202 { pending: true, run } after a minute and the scoring
 * goes on. The page then waits for it with GET /api/intelligence/profile?run=<run>.
 */

import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { scoreInstagramProfile } from "@/lib/ai/gemini";
import { NoAnswerError, isBusyError } from "@/lib/ai/model-fallback";
import { canUseSession } from "@/lib/auth/session-access";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { cleanProfileScore } from "@/lib/intelligence/instagram";
import { findInstagramProfile, seenFor } from "@/lib/intelligence/instagram-lookup";
import { handleFrom, inlineImage, normaliseHandle, profileAsText, profileForScoring, type InstagramProfile } from "@/lib/intelligence/instagram-profile";
import { AI_BUSY, settleWithin } from "@/lib/intelligence/still-writing";
import { getSession, updateMessage } from "@/lib/intelligence/store";
import type { ScoredProfile } from "@/lib/intelligence/types";
import { rejectIfTooMany } from "@/lib/security/rate-limit";
import { readForm } from "@/lib/security/request-body";

const MAX_IMAGES = 2;
/** The page shrinks screenshots before sending them; this only stops something unreasonable. */
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"]);

/** A finished score, or what went wrong, ready to send. */
interface Outcome {
  status: number;
  body: Record<string, unknown>;
}

// Scores being worked on, kept a while after they finish so a waiting page can collect them.
const KEEP_MS = 10 * 60 * 1000;
const state = globalThis as unknown as { __profileRuns?: Map<string, { userId: string; outcome: Promise<Outcome> }> };
const runs = (state.__profileRuns ??= new Map());

/** The outcome if it's ready within a minute, or "still working" with the run to ask for. */
async function answer(id: string, outcome: Promise<Outcome>): Promise<NextResponse> {
  const settled = await settleWithin(outcome);
  if (!settled.done) return NextResponse.json({ pending: true, run: id }, { status: 202 });
  return NextResponse.json(settled.value.body, { status: settled.value.status });
}

export async function GET(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;
  const claims = await getSignedInClaims();
  if (!claims) return NextResponse.json({ error: "Log in to score your profile.", loginRequired: true }, { status: 401 });
  const id = new URL(request.url).searchParams.get("run") ?? "";
  const run = runs.get(id);
  if (!run || run.userId !== claims.userId) {
    return NextResponse.json({ error: "That score was lost on the way. Please send your profile again." }, { status: 404 });
  }
  return answer(id, run.outcome);
}

export async function POST(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;
  const claims = await getSignedInClaims();
  if (!claims) return NextResponse.json({ error: "Log in to score your profile.", loginRequired: true }, { status: 401 });

  const maxBytes = MAX_IMAGES * MAX_IMAGE_BYTES + 256 * 1024;
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) {
    return NextResponse.json({ error: "Those screenshots are too large. Try smaller ones." }, { status: 413 });
  }
  let form: FormData;
  try {
    form = await readForm(request, maxBytes);
  } catch {
    return NextResponse.json({ error: "The upload didn't come through. Please try again." }, { status: 400 });
  }

  const sessionId = form.get("sessionId");
  const messageId = form.get("messageId");
  if (typeof sessionId !== "string" || typeof messageId !== "string") {
    return NextResponse.json({ error: "Missing sessionId or messageId" }, { status: 400 });
  }
  const session = await getSession(sessionId);
  if (!session || !(await canUseSession(session))) return NextResponse.json({ error: "Session not found or expired" }, { status: 404 });
  const strategy = session.messages?.find((m) => m.id === messageId && m.role === "assistant");
  if (!strategy) return NextResponse.json({ error: "That strategy isn't in this analysis." }, { status: 404 });

  const text = typeof form.get("text") === "string" ? (form.get("text") as string).trim().slice(0, 2000) : "";
  const files = form.getAll("images").filter((f): f is File => typeof f !== "string").slice(0, MAX_IMAGES);
  for (const f of files) {
    if (!IMAGE_TYPES.has(f.type)) return NextResponse.json({ error: "Screenshots need to be PNG, JPEG, WebP or HEIC images." }, { status: 415 });
    if (f.size > MAX_IMAGE_BYTES) return NextResponse.json({ error: "One of the screenshots is too large. Try a smaller one." }, { status: 413 });
  }
  const typed = form.get("username");
  const handle = typeof typed === "string" && typed ? normaliseHandle(typed) : null;
  if (typed && !handle) return NextResponse.json({ error: "That doesn't look like an Instagram username." }, { status: 400 });
  if (!files.length && text.length < 10 && !handle) {
    return NextResponse.json({ error: "Add your username or a screenshot of your profile." }, { status: 400 });
  }

  const limited = rejectIfTooMany(request, "plan", claims.userId);
  if (limited) return limited;

  // The profile they confirmed: normally still remembered from ./read a moment ago. When Instagram
  // wouldn't show it, they said yes to what their screenshot showed: score the screenshot alone.
  // No Google step here: ./read already had its one try. What their screenshot showed there (bio,
  // counts) goes on top, so an older copy's numbers never reach the score.
  let crawled: InstagramProfile | undefined;
  if (handle) {
    const found = await findInstagramProfile(handle, { mayUseGoogle: () => false });
    if (found.ok) crawled = profileForScoring(found.profile, seenFor(claims.userId, handle));
    else if (!files.length) return NextResponse.json({ error: found.message, reason: found.reason }, { status: found.reason === "notFound" ? 404 : 503 });
  }

  const images = await Promise.all(files.map(async (f) => ({ mimeType: f.type, data: Buffer.from(await f.arrayBuffer()).toString("base64") })));
  const score = async (): Promise<Outcome> => {
    try {
      const raw = await scoreInstagramProfile({
        company: session.companyIntelligence ?? { name: session.onboardingInput?.companyName || "the business", industry: "", description: "" },
        market: session.marketIntelligence?.research?.market,
        text,
        images,
        crawled: crawled && profileAsText(crawled),
        photo: inlineImage(crawled?.picture),
      });
      const profileScore = cleanProfileScore(raw);
      if (!profileScore) {
        return {
          status: 422,
          body: { error: "Loopy couldn't see enough of your profile to score it. Add a screenshot of the top of your profile." },
        };
      }
      // Google's copy only filled gaps around a screenshot: the header says so
      const profile: ScoredProfile = crawled
        ? { username: crawled.username, fullName: crawled.fullName, picture: crawled.picture, from: crawled.from === "google" && files.length ? "screenshot" : "instagram" }
        : { username: handle ?? handleFrom((raw as { username?: unknown } | null)?.username), from: files.length ? "screenshot" : "text" };
      profileScore.profile = profile;
      await updateMessage(session.id, strategy.id, { profileScore });
      return { status: 200, body: { profileScore } };
    } catch (error) {
      console.warn(`[Profile] Couldn't score a profile for ${session.id}:`, error instanceof Error ? error.message : error);
      const busy = isBusyError(error) || error instanceof NoAnswerError;
      return { status: 503, body: { error: busy ? AI_BUSY : "Loopy couldn't score your profile just now. Please try again in a moment.", retryable: true } };
    }
  };

  const id = randomUUID();
  const outcome = score();
  runs.set(id, { userId: claims.userId, outcome });
  outcome.finally(() => setTimeout(() => runs.delete(id), KEEP_MS).unref());
  return answer(id, outcome);
}
