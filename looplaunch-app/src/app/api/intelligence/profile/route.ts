/**
 * POST /api/intelligence/profile  (multipart form)
 *   sessionId, messageId   the analysis and its strategy answer
 *   text                   optional: handle, name, bio, link, highlights, typed or pasted
 *   images                 optional: up to 2 screenshots of the profile (PNG, JPEG, WebP, HEIC)
 *
 * The Content tab's Instagram profile score: Loopy scores the profile out of 100 on 12 parts and
 * rewrites the ones that lose points (src/lib/intelligence/instagram.ts). One AI call, about
 * ₹0.5. The screenshots are read and dropped; only the score is saved, on the strategy answer.
 */

import { NextResponse } from "next/server";
import { scoreInstagramProfile } from "@/lib/ai/gemini";
import { canUseSession } from "@/lib/auth/session-access";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { cleanProfileScore } from "@/lib/intelligence/instagram";
import { getSession, updateMessage } from "@/lib/intelligence/store";
import { rejectIfTooMany } from "@/lib/security/rate-limit";

const MAX_IMAGES = 2;
/** The page shrinks screenshots before sending them; this only stops something unreasonable. */
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp", "image/heic", "image/heif"]);
/** Well under Cloudflare's 100 s. */
const TIMEOUT_MS = 75_000;

export async function POST(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;
  const claims = await getSignedInClaims();
  if (!claims) return NextResponse.json({ error: "Log in to score your profile.", loginRequired: true }, { status: 401 });

  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > MAX_IMAGES * MAX_IMAGE_BYTES + 256 * 1024) {
    return NextResponse.json({ error: "Those screenshots are too large. Try smaller ones." }, { status: 413 });
  }
  let form: FormData;
  try {
    form = await request.formData();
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
  if (!files.length && text.length < 10) {
    return NextResponse.json({ error: "Add a screenshot of your profile, or paste your name and bio." }, { status: 400 });
  }

  const limited = rejectIfTooMany(request, "plan", claims.userId);
  if (limited) return limited;

  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const images = await Promise.all(files.map(async (f) => ({ mimeType: f.type, data: Buffer.from(await f.arrayBuffer()).toString("base64") })));
    const raw = await Promise.race([
      scoreInstagramProfile({
        company: session.companyIntelligence ?? { name: session.onboardingInput?.companyName || "the business", industry: "", description: "" },
        market: session.marketIntelligence?.research?.market,
        text,
        images,
      }),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("timed out")), TIMEOUT_MS);
      }),
    ]);
    const profileScore = cleanProfileScore(raw);
    if (!profileScore) {
      return NextResponse.json(
        { error: "Loopy couldn't see enough of your profile to score it. Add a screenshot of the top of your profile, or paste your bio." },
        { status: 422 }
      );
    }
    await updateMessage(session.id, strategy.id, { profileScore });
    return NextResponse.json({ profileScore });
  } catch (error) {
    console.warn(`[Profile] Couldn't score a profile for ${session.id}:`, error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "Loopy couldn't score your profile just now. Please try again in a moment.", retryable: true }, { status: 503 });
  } finally {
    clearTimeout(timer);
  }
}
