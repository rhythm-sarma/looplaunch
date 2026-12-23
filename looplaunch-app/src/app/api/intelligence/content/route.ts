/**
 * GET /api/intelligence/content?sessionId=…
 *
 * The ☰ menu's content tools (best time to post, news hooks, caption keywords) for one
 * analysis. New analyses collect them while they're made; older ones collect them here the
 * first time the tools open (5 SerpApi searches and one Gemini call), and save them, so every
 * later open is free. Older saved results may also hold YouTube videos; they're sent as they
 * are and nothing shows them.
 */

import { NextResponse } from "next/server";
import { canUseSession } from "@/lib/auth/session-access";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { getSession, updateSession } from "@/lib/intelligence/store";
import type { ContentIntel } from "@/lib/intelligence/types";
import { settleWithin } from "@/lib/intelligence/still-writing";
import { startContentResearch } from "@/lib/research/content";
import { marketFromStored } from "@/lib/research/market";
import { rejectIfTooMany } from "@/lib/security/rate-limit";

/** After a run that found nothing, wait this long before searching again. */
const RETRY_AFTER_MS = 10 * 60 * 1000;

/** How long the search results wait for Loopy's hooks and captions. After that they're shown, and the ideas follow. */
const IDEAS_WITHIN_MS = 12_000;

// One run per analysis at a time (a double click mustn't pay twice), shared across requests.
const state = globalThis as unknown as {
  __contentRuns?: Map<string, Promise<ContentIntel | null>>;
  __contentFailedAt?: Map<string, number>;
  /** Analyses whose hooks and captions are still being written */
  __contentWriting?: Set<string>;
};
const running = (state.__contentRuns ??= new Map());
const failedAt = (state.__contentFailedAt ??= new Map());
const writing = (state.__contentWriting ??= new Set());

/** Saves onto the newest copy, so nothing written meanwhile (answers, quick answers) is lost. */
async function save(sessionId: string, content: ContentIntel) {
  const fresh = await getSession(sessionId);
  if (fresh?.marketIntelligence) await updateSession(sessionId, { marketIntelligence: { ...fresh.marketIntelligence, contentIntel: content } });
}

const hasAnything = (c: ContentIntel) => Boolean(c.bestTime || c.news.length || c.keywords.length);

export async function GET(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;
  const claims = await getSignedInClaims();
  if (!claims) {
    return NextResponse.json({ error: "Log in to see the content tools.", loginRequired: true }, { status: 401 });
  }

  const sessionId = new URL(request.url).searchParams.get("sessionId");
  if (!sessionId) return NextResponse.json({ error: "Missing sessionId" }, { status: 400 });

  const session = await getSession(sessionId);
  if (!session || !(await canUseSession(session))) {
    return NextResponse.json({ error: "Session not found or expired" }, { status: 404 });
  }
  const stored = session.marketIntelligence?.contentIntel;
  if (stored) return NextResponse.json({ content: stored, writing: writing.has(sessionId) });

  if (!session.companyIntelligence || !session.marketIntelligence) {
    return NextResponse.json({ error: "This analysis isn't finished yet." }, { status: 409 });
  }
  if (Date.now() - (failedAt.get(sessionId) ?? 0) < RETRY_AFTER_MS) {
    return NextResponse.json({ error: "Couldn't find anything just now. Try again in a few minutes." }, { status: 503 });
  }

  let run = running.get(sessionId);
  if (!run) {
    // Only a new run spends searches, so only a new run counts toward the limit.
    const limited = rejectIfTooMany(request, "content", claims.userId);
    if (limited) return limited;
    const profile = session.companyIntelligence;
    const market = marketFromStored(session.marketIntelligence.research?.market);
    run = startContentResearch({ profile, market, sessionId })
      .then(async ({ searched, complete }) => {
        if (!hasAnything(searched)) {
          failedAt.set(sessionId, Date.now());
          return null;
        }
        const ideas = await settleWithin(complete, IDEAS_WITHIN_MS);
        if (ideas.done) {
          await save(sessionId, ideas.value);
          return ideas.value;
        }
        // Google's AI is slow: show what the searches found, and add Loopy's ideas when they come.
        writing.add(sessionId);
        await save(sessionId, searched);
        complete
          .then((content) => save(sessionId, content))
          .catch((e) => console.error("[Content] Couldn't save the hooks and captions:", e instanceof Error ? e.message : e))
          .finally(() => writing.delete(sessionId));
        return searched;
      })
      .catch((e) => {
        console.error("[Content] Run failed:", e instanceof Error ? e.message : e);
        failedAt.set(sessionId, Date.now());
        return null;
      })
      .finally(() => running.delete(sessionId));
    running.set(sessionId, run);
  }

  const content = await run;
  if (!content) return NextResponse.json({ error: "Couldn't find anything just now. Try again in a few minutes." }, { status: 503 });
  return NextResponse.json({ content, writing: writing.has(sessionId) });
}
