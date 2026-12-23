/**
 * POST /api/intelligence/gather
 *
 * Main intelligence pipeline endpoint. Receives the onboarding answers and runs:
 * 1. Crawl the website (the built-in fetch crawler)
 * 2. Business profile: what they sell, to whom, and where (Gemini, from the crawled pages and
 *    the optional pitch deck the founder uploaded)
 * 3. Search Intel research (src/lib/research/orchestrator.ts): competitors, competitor ads,
 *    Ad Library and buyer questions within the configured search budget, reusing cached results
 * 4. Market analysis, AI answers to the buyer questions and the strategic diagnosis, together
 *    (Gemini, all from that research brief)
 * 6. Everything is stored on the session (Supabase + in-memory cache)
 *
 * Returns immediately with a sessionId (202 Accepted). Poll /api/intelligence/status.
 */

import { NextResponse } from "next/server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import type { CrawlResult, GatherResponse, MarketIntelligence, OnboardingInput, PipelineStatus, PitchDeckUpload } from "@/lib/intelligence/types";
import { cleanDeckText } from "@/lib/deck/extract";
import { cleanStartDate } from "@/lib/intelligence/start-date";
import { createSession, updateSession, updateStatus } from "@/lib/intelligence/store";
import { crawlWebsite, crawlResultToText } from "@/lib/crawler/website-crawler";
import { buildBusinessProfile } from "@/lib/ai/business-profiler";
import { runResearch } from "@/lib/research/orchestrator";
import { runContentResearch } from "@/lib/research/content";
import { marketFromStored } from "@/lib/research/market";
import { buildResearchBrief } from "@/lib/ai/research-brief";
import { analyzeMarket, answerBuyerQuestions, generateDiagnosis } from "@/lib/ai/gemini";
import { rejectIfTooMany } from "@/lib/security/rate-limit";
import { readJson } from "@/lib/security/request-body";
import { getSignedInClaims } from "@/lib/auth/supabase-server";

// ──────────────────────────────────────────────
// Validation (9-question format)
// ──────────────────────────────────────────────

/** The answers go into AI prompts, so each has a limit. The longest real one so far is under 500 characters. */
const MAX_ANSWER_CHARS = 2000;
const MAX_CHOICES = 20;

const answer = (value: unknown) => (typeof value === "string" ? value.slice(0, MAX_ANSWER_CHARS) : "");
const choices = (value: unknown) => (Array.isArray(value) ? value.slice(0, MAX_CHOICES).map(answer).filter(Boolean) : []);

function validateInput(data: Record<string, unknown>): OnboardingInput | null {
  // Website is the only strictly required field
  if (!data.website || typeof data.website !== "string" || data.website.length > MAX_ANSWER_CHARS) return null;

  return {
    website: data.website,
    role: answer(data.role),
    industry: answer(data.industry),
    stage: answer(data.stage),
    coreOffer: answer(data.coreOffer),
    audience: choices(data.audience),
    salesChannels: choices(data.salesChannels),
    biggestHeadache: answer(data.biggestHeadache),
    thirtyDayGoal: answer(data.thirtyDayGoal),
    companyName: answer(data.companyName) || undefined,
    // "When do you want to start?" (the New analysis page): the founder's own date, or nothing
    startDate: cleanStartDate(data.startDate),
  };
}

/**
 * The optional pitch deck sent with the answers (read by /api/intelligence/deck). Only its name
 * and size go on the analysis; the text is read once, by the business profile, and not stored.
 */
function readPitchDeck(body: Record<string, unknown>): PitchDeckUpload | null {
  const deck = body.pitchDeck as Partial<PitchDeckUpload> | null | undefined;
  if (!deck || typeof deck !== "object" || typeof deck.text !== "string" || !deck.text.trim()) return null;
  return {
    fileName: String(deck.fileName || "Pitch deck").slice(0, 120),
    pages: Math.max(0, Math.min(999, Math.round(Number(deck.pages) || 0))),
    kind: deck.kind === "pptx" ? "pptx" : "pdf",
    text: cleanDeckText(deck.text),
  };
}

// ──────────────────────────────────────────────
// Pipeline Orchestrator (runs asynchronously)
// ──────────────────────────────────────────────

async function runPipeline(sessionId: string, input: OnboardingInput, deckText?: string) {
  // What the wait screen says. The research doesn't wait for it to be saved: saves of one analysis
  // keep their order (store.ts), and the screen reads the copy in memory.
  const say = (status: PipelineStatus, statusMessage: string) => void updateStatus(sessionId, status, statusMessage);
  try {
    // ─── STAGE 1: Crawl the website ───
    say("crawling_company", "Reading your website...");
    let companyCrawl: CrawlResult;
    try {
      companyCrawl = await crawlWebsite(input.website);
    } catch (e) {
      console.error("[Pipeline] Company crawl failed:", e);
      companyCrawl = { pages: [], domain: "", totalPages: 0, crawledAt: new Date().toISOString() };
    }
    const companyText = crawlResultToText(companyCrawl);

    // ─── STAGE 2: Business profile ───
    say("analyzing_company", "Working out what you sell, to whom, and where...");
    const companyIntel = await buildBusinessProfile(input, companyText, deckText);
    companyIntel.rawCrawlData = companyCrawl;
    input.companyName = companyIntel.name;

    // ─── STAGE 3: Search Intel research (budgeted, cached, ledgered) ───
    void updateSession(sessionId, {
      companyIntelligence: companyIntel,
      onboardingInput: input,
      status: "crawling_competitors",
      statusMessage: "Searching Google for your competitors, their ads and your buyers' questions...",
    });
    const research = await runResearch(companyIntel, { sessionId });
    // The ☰ menu's content tools (6 more searches) run alongside the AI writing below, so they
    // add no wait, and are saved before the strategy is written so Loopy can use them.
    const contentPromise = runContentResearch({ profile: companyIntel, market: marketFromStored(research.research.market), sessionId }).catch((e) => {
      console.warn("[Pipeline] Content tools research failed:", e instanceof Error ? e.message : e);
      return undefined;
    });

    // ─── STAGE 4: Market analysis + AI answers to the buyer questions ───
    void updateSession(sessionId, {
      competitorIntelligence: research.competitors,
      status: "analyzing_market",
      statusMessage: "Reading the market evidence...",
    });
    const searchData: MarketIntelligence = {
      industryOverview: "",
      marketSize: "",
      growthTrends: [],
      keyPlayers: [],
      emergingTrends: [],
      customerBehaviors: [],
      regulations: [],
      opportunities: [],
      threats: [],
      keywordAds: research.ads,
      shoppingResults: research.shopping,
      peopleAlsoAsk: research.questions.map((q) => ({
        id: q.id,
        question: q.question,
        sourceQuery: q.sourceQuery,
        observedAt: q.observedAt,
        snippet: q.snippet,
        title: q.title,
        link: q.link,
      })),
      organicKeywords: research.organic.map((o) => ({ position: o.position, title: o.title, link: o.link, snippet: o.snippet })),
      generatedQueries: research.queries,
      messagingPatterns: research.messagingPatterns,
      strategicOpportunities: research.strategicOpportunities,
      strategicThreats: research.strategicThreats,
      collectedAt: research.research.dataCollectedAt || research.research.completedAt,
      research: research.research,
    };
    const brief = buildResearchBrief({ company: companyIntel, competitors: research.competitors, market: searchData });

    // Gemini answers are labelled as AI in Search Intel; Google's own answer stays in `snippet`.
    // The diagnosis is written at the same time, from the same research brief. All three are
    // written for the market the research ran in (Google India for most businesses).
    const [marketAnalysis, answers, diagnosis, contentIntel] = await Promise.all([
      analyzeMarket(input, brief, research.research.market),
      answerBuyerQuestions(
        research.questions.map((q) => q.question),
        companyIntel,
        research.research.market
      ),
      generateDiagnosis(companyIntel, research.competitors, { ...searchData, analysisUnavailable: true }, input),
      contentPromise,
    ]);
    // Only the analysis fields come from Gemini; it can't overwrite collected search data.
    const { industryOverview, marketSize, growthTrends, keyPlayers, emergingTrends, customerBehaviors, regulations, opportunities, threats, analysisUnavailable } =
      marketAnalysis;
    const marketIntel: MarketIntelligence = {
      ...searchData,
      industryOverview,
      marketSize,
      growthTrends,
      keyPlayers,
      emergingTrends,
      customerBehaviors,
      regulations,
      opportunities,
      threats,
      analysisUnavailable,
      contentIntel,
      peopleAlsoAsk: (searchData.peopleAlsoAsk || []).map((q) => {
        const a = answers.find((x) => x.question === q.question);
        return a ? { ...q, answer: a.answer, tip: a.tip } : q;
      }),
    };

    // ─── DONE ─── (the diagnosis was written alongside the market analysis above)
    await updateSession(sessionId, {
      marketIntelligence: marketIntel,
      ...(diagnosis ? { diagnosis } : {}),
      status: "ready",
      statusMessage: "Intelligence gathering complete. Ready for questions.",
    });
    console.log(`[Pipeline] Session ${sessionId} complete: research ${research.research.status}, ${research.competitors.length} competitors.`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.error(`[Pipeline] Fatal error for session ${sessionId}:`, msg);
    await updateSession(sessionId, {
      status: "error",
      statusMessage: "An error occurred during intelligence gathering.",
      error: msg,
    });
  }
}

// ──────────────────────────────────────────────
// Route Handler
// ──────────────────────────────────────────────

export async function POST(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;
  // Each analysis spends real searches and AI calls: a limit per person (or address, signed out).
  const claims = await getSignedInClaims();
  const limited = rejectIfTooMany(request, "gather", claims?.userId);
  if (limited) return limited;

  try {
    const body = await readJson(request);
    const input = validateInput(body);

    if (!input) {
      return NextResponse.json(
        { error: "Invalid input. 'website' is required." },
        { status: 400 }
      );
    }

    if (!process.env.GEMINI_API_KEY) {
      console.warn("[Pipeline] GEMINI_API_KEY is not set — pipeline will operate using contextual demo mode.");
    }

    const deck = readPitchDeck(body);
    if (deck) input.pitchDeck = { fileName: deck.fileName, pages: deck.pages, kind: deck.kind };

    // Create session and start pipeline asynchronously
    const session = await createSession(input, claims?.userId);

    // Run pipeline in background (don't await: return immediately)
    runPipeline(session.id, input, deck?.text).catch((e) => {
      console.error("[Pipeline] Unhandled error:", e);
    });

    const response: GatherResponse = {
      sessionId: session.id,
      status: "crawling_company",
      message: "Intelligence gathering started. Poll /api/intelligence/status for progress.",
    };

    return NextResponse.json(response, { status: 202 }); // 202 Accepted
  } catch (error) {
    console.error("[API] /intelligence/gather error:", error);
    return NextResponse.json(
      { error: "Internal server error" },
      { status: 500 }
    );
  }
}
