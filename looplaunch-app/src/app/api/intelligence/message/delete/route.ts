/**
 * POST /api/intelligence/message/delete
 *
 * Body: { sessionId, messageId }
 * Deletes one follow-up from the signed-in person's analysis: a question on the Strategy or Content
 * tab with Loopy's answer to it, or an answer saved without its question (plan.ts followUpToDelete).
 * Never the strategy itself or the prompt that asked for it: the plan, the scripts, the ticked days
 * and the script statuses are saved on the strategy, and they stay. No AI.
 */

import { NextResponse } from "next/server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { deleteFollowUp, getSession } from "@/lib/intelligence/store";
import { rejectIfTooMany } from "@/lib/security/rate-limit";
import { readJson } from "@/lib/security/request-body";

export async function POST(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;

  const claims = await getSignedInClaims();
  if (!claims) {
    return NextResponse.json({ error: "Log in to delete your questions.", loginRequired: true }, { status: 401 });
  }
  const limited = rejectIfTooMany(request, "messageDelete", claims.userId);
  if (limited) return limited;

  const body = await readJson(request);
  if (typeof body.sessionId !== "string" || typeof body.messageId !== "string" || !body.sessionId || !body.messageId) {
    return NextResponse.json({ error: "Missing sessionId or messageId" }, { status: 400 });
  }

  // Only the owner. An analysis nobody owns yet is claimed as soon as its page opens signed in.
  const session = await getSession(body.sessionId);
  if (!session || session.userId !== claims.userId) {
    return NextResponse.json({ error: "Analysis not found" }, { status: 404 });
  }

  const result = await deleteFollowUp(session.id, body.messageId);
  if (result === "not-found") {
    return NextResponse.json({ error: "That question isn't in this analysis any more." }, { status: 404 });
  }
  if (result === "refused") {
    return NextResponse.json({ error: "Only your own questions and Loopy's answers to them can be deleted, not the strategy." }, { status: 422 });
  }
  if (result === "failed") {
    return NextResponse.json({ error: "Couldn't delete that just now. Please try again." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, removed: result.removed });
}
