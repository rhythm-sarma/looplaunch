/**
 * POST /api/intelligence/ask
 *
 * Strategic question-answering endpoint.
 * Uses stored intelligence to answer the user's marketing strategy questions.
 *
 * Requires a valid sessionId with status "ready". For a signed-out visitor the first answer
 * (their 7-day strategy) is written and saved but not sent: they see it once they log in.
 * Anything after that needs a login.
 */

import { NextResponse } from "next/server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { getSession, addMessageToSession } from "@/lib/intelligence/store";
import { claimStrategy, releaseStrategy } from "@/lib/intelligence/pending";
import { canUseSession } from "@/lib/auth/session-access";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { answerQuestion } from "@/lib/ai/gemini";
import { retrieveFrameworkContext } from "@/lib/ai/framework-retriever";
import { researchQuestion } from "@/lib/research/tavily";
import { analyzeUserQuery } from "@/lib/ai/query-classifier";
import { humanizeMessage } from "@/lib/intelligence/humanize";
import { historyFor, isBuiltInPrompt, sectionContextFor, strategyAnswers } from "@/lib/intelligence/plan";
import { isSmallTalk, smallTalkReply } from "@/lib/intelligence/small-talk";
import type {
  AnalysisSection,
  AskResponse,
  StrategicQuestion,
  ChatMessage,
  TavilySearchResult,
} from "@/lib/intelligence/types";

const SECTIONS: AnalysisSection[] = ["strategy", "content", "mindmap", "research"];
import { rejectIfTooMany } from "@/lib/security/rate-limit";

export async function POST(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;
  const limited = rejectIfTooMany(request, "ask", (await getSignedInClaims())?.userId);
  if (limited) return limited;

  try {
    const body = (await request.json()) as Partial<StrategicQuestion> & { planId?: string };

    // Validate input
    if (!body.sessionId || !body.question) {
      return NextResponse.json(
        { error: "Missing sessionId or question" },
        { status: 400 }
      );
    }

    const { sessionId, question } = body;
    // The tab it was asked from; the built-in strategy prompts belong to no tab.
    const section: AnalysisSection | undefined = isBuiltInPrompt(question)
      ? undefined
      : SECTIONS.includes(body.section as AnalysisSection)
        ? (body.section as AnalysisSection)
        : "strategy";
    console.log(`\n[PIPELINE] Strategic question received (Session: ${sessionId})`);
    console.log(`[PIPELINE] Question: "${question}"`);

    // Get session (or fallback test session if testing directly)
    let session = await getSession(sessionId);

    if (!session && (sessionId === "test" || sessionId.startsWith("test_"))) {
      console.log(`[PIPELINE] Using demo test session context for sessionId: "${sessionId}"`);
      session = await getSession("test"); // Trigger createTestSession
    }

    if (!session) {
      return NextResponse.json(
        { error: "Session not found or expired" },
        { status: 404 }
      );
    }

    if (!(await canUseSession(session))) {
      return NextResponse.json(
        { error: "Session not found or expired" },
        { status: 404 }
      );
    }

    // Signed-out visitors may only start their first answer. Counting replies (not questions)
    // still lets them retry a first strategy that failed.
    const hasReply = session.messages?.some((m) => m.role === "assistant");
    const signedIn = Boolean(await getSignedInClaims());
    if (hasReply && !signedIn) {
      return NextResponse.json(
        { error: "Log in to keep chatting with Loopy.", loginRequired: true },
        { status: 401 }
      );
    }

    // Check pipeline is complete
    if (session.status !== "ready") {
      return NextResponse.json(
        {
          error: `Intelligence gathering is not complete. Current status: ${session.status}`,
          status: session.status,
          statusMessage: session.statusMessage,
        },
        { status: 409 }
      );
    }

    // The diagnosis is optional: when Gemini couldn't write one, answers use the research alone.
    if (!session.companyIntelligence || !session.marketIntelligence) {
      return NextResponse.json(
        { error: "Intelligence data is incomplete. Please re-run the gathering pipeline." },
        { status: 500 }
      );
    }

    // The first strategy is written once: a second request while it's being written just waits for it.
    const first = !hasReply;
    if (first && !claimStrategy(sessionId)) {
      return NextResponse.json({ pending: true }, { status: 202 });
    }
    try {
      return await answerAndSave(session, sessionId, question, signedIn, section, typeof body.planId === "string" ? body.planId : undefined);
    } finally {
      if (first) releaseStrategy(sessionId);
    }
  } catch (error) {
    console.error("[API] /intelligence/ask error:", error);
    return NextResponse.json(
      { error: "Failed to generate answer. Please try again." },
      { status: 500 }
    );
  }
}

async function answerAndSave(
  session: NonNullable<Awaited<ReturnType<typeof getSession>>>,
  sessionId: string,
  question: string,
  signedIn: boolean,
  section: AnalysisSection | undefined,
  planId: string | undefined
) {
  // Checked by the caller already; repeated so TypeScript knows both are there.
  if (!session.companyIntelligence || !session.marketIntelligence) {
    return NextResponse.json({ error: "Intelligence data is incomplete. Please re-run the gathering pipeline." }, { status: 500 });
  }

  // "ok", "thanks", "hi": not questions, so a short reply and no model call (it used to cost a
  // full answer, and an "ok" after an offer once wrote a whole set of scripts).
  if (section && isSmallTalk(question)) {
    const now = new Date().toISOString();
    const reply = smallTalkReply(question, section);
    await addMessageToSession(sessionId, { id: `msg_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, role: "user", content: question, timestamp: now, section });
    await addMessageToSession(sessionId, { id: `msg_a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, role: "assistant", content: reply, timestamp: now, section, followUpQuestions: [], queryIntent: "small_talk" });
    if (!signedIn) return NextResponse.json({ locked: true });
    const response: AskResponse = {
      answer: { question, answer: reply, confidence: "high", followUpQuestions: [], generatedAt: now, queryIntent: "small_talk" },
      messages: session.messages?.map(humanizeMessage),
    };
    return NextResponse.json(response);
  }

  // Capture conversation history before this turn. A question from a tab sees the strategies and
  // that tab's own questions, not the other tabs' (src/lib/intelligence/plan.ts historyFor).
  const allMessages: ChatMessage[] = session.messages ? [...session.messages] : [];
  const priorHistory: ChatMessage[] = section ? historyFor(allMessages, section) : allMessages;

  // What the tab shows (the plan, the scripts, the research), for an answer about it
  const strategies = strategyAnswers(allMessages);
  const shown = strategies.find((s) => s.message.id === planId) ?? strategies.at(-1);
  const sectionContext = section ? sectionContextFor(section, shown?.message, shown?.label) : undefined;

  // ─── STEP 1: The user's message (saved only once there's an answer, so a failed try leaves no orphan) ───
  const userMessage: ChatMessage = {
    id: `msg_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    role: "user",
    content: question,
    timestamp: new Date().toISOString(),
    ...(section ? { section } : {}),
  };

  // ─── STEP 2: Query Understanding & Intent Classification ───
  const analysis = analyzeUserQuery(
    question,
    priorHistory,
    session.companyIntelligence.name
  );
  console.log(`[QUERY UNDERSTANDING] Intent: ${analysis.intent} | Needs Search: ${analysis.needsWebResearch}`);
  if (analysis.resolvedReference) {
    console.log(`[QUERY UNDERSTANDING] Resolved Reference: ${analysis.resolvedReference}`);
  }

  // ─── STEP 3: Selective Web Research (Only when factual search is required) ───
  let researchResults: TavilySearchResult[] = [];
  let researchStatus: "success" | "no_results" | "failed" | "unconfigured" = "unconfigured";

  if (analysis.needsWebResearch && analysis.searchQuery) {
    // Favour pages from the market this analysis researched (India for most businesses).
    const research = await researchQuestion(analysis.searchQuery, {
      country: session.marketIntelligence.research?.market.country,
    });
    researchResults = research.results;
    researchStatus = research.status;
  }

  // ─── STEP 3.5: Retrieve Loop Launch Framework Knowledge (RAG) ───
  const framework = await retrieveFrameworkContext(
    question,
    session.companyIntelligence?.industry
  );

  // ─── STEP 4: Conversational Strategic Reasoning ───
  let answer;
  try {
    answer = await answerQuestion(
      question,
      session.companyIntelligence,
      session.competitorIntelligence || [],
      session.marketIntelligence,
      session.diagnosis ?? null,
      researchResults,
      researchStatus,
      priorHistory,
      session.conversationSummary,
      analysis,
      framework.formattedContext,
      session.onboardingInput,
      sectionContext
    );
  } catch {
    // No made-up fallback answer: say so, and let the user try again.
    return NextResponse.json(
      { error: "Loopy couldn't answer right now (the AI service is busy). Please try again in a moment.", retryable: true },
      { status: 503 }
    );
  }
  await addMessageToSession(sessionId, userMessage);

  // ─── STEP 5: Add Assistant Response to Persistent History ───
  const assistantMessage: ChatMessage = {
    id: `msg_a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    role: "assistant",
    content: answer.answer,
    timestamp: new Date().toISOString(),
    evidence: answer.evidence,
    sources: answer.sources,
    confidence: answer.confidence,
    followUpQuestions: answer.followUpQuestions,
    queryIntent: analysis.intent,
    researchStatus: answer.researchStatus,
    ...(section ? { section } : {}),
  };
  await addMessageToSession(sessionId, assistantMessage);

  console.log(`[PIPELINE] Conversational answer saved for session: ${sessionId}\n`);

  // Signed out: saved for after they log in, but not sent.
  if (!signedIn) return NextResponse.json({ locked: true });

  const response: AskResponse = {
    answer,
    // Answers saved before the no-em-dash rule are cleaned on the way out.
    messages: session.messages?.map(humanizeMessage),
  };
  return NextResponse.json(response);
}
