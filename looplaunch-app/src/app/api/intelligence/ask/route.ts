/**
 * POST /api/intelligence/ask
 *
 * Strategic question-answering endpoint.
 * Uses stored intelligence to answer the user's marketing strategy questions.
 *
 * Requires a valid sessionId with status "ready". For a signed-out visitor the first answer
 * (their 7-day strategy) is written and saved but not sent: they see it once they log in.
 * Anything after that needs a login.
 *
 * A next week is a long answer. When Google's AI is slow, it answers 202 { writing: true } after a
 * minute and the writing goes on; the page asks again with `waiting: true`, which joins that run
 * and never starts one (the same way as the plan route).
 */

import { NextResponse } from "next/server";
import { rejectIfNoAccess } from "@/lib/auth/team-guard";
import { getSession, addMessagesToSession } from "@/lib/intelligence/store";
import { claimStrategy, releaseStrategy } from "@/lib/intelligence/pending";
import { canUseSession } from "@/lib/auth/session-access";
import { getSignedInClaims } from "@/lib/auth/supabase-server";
import { answerQuestion, writeVideoScripts } from "@/lib/ai/gemini";
import { retrieveFrameworkContext } from "@/lib/ai/framework-retriever";
import { researchQuestion } from "@/lib/research/tavily";
import { analyzeUserQuery } from "@/lib/ai/query-classifier";
import { contentWeeks, isNextWeekRequest, weekAnswer, weekPlanAnswer, weekToWrite } from "@/lib/intelligence/content-weeks";
import { humanizeMessage, stripDashes } from "@/lib/intelligence/humanize";
import { cleanScripts, cleanWeekDays, historyFor, isBuiltInPrompt, sectionContextFor, strategyAnswers, withDates } from "@/lib/intelligence/plan";
import { isYmd, weekdayOf, weekSpan } from "@/lib/intelligence/start-date";
import { alignWeek } from "@/lib/plan-email/plan";
import { isSmallTalk, smallTalkReply } from "@/lib/intelligence/small-talk";
import { AI_BUSY, settleWithin } from "@/lib/intelligence/still-writing";
import { CONTENT_REDIRECT, contentRedirectReply, isContentPointer, isContentQuestion, isScriptSetRequest } from "@/lib/intelligence/strategy-chat";
import type {
  AskResponse,
  AskSection,
  StrategicQuestion,
  ChatMessage,
  PlanDay,
  TavilySearchResult,
  VideoScript,
} from "@/lib/intelligence/types";

import { rejectIfTooMany } from "@/lib/security/rate-limit";
import { readJson } from "@/lib/security/request-body";

/** One next week per strategy at a time: a second request (a slow first one, two open tabs) joins it, so it's never written or paid for twice. */
const state = globalThis as unknown as { __weekRuns?: Map<string, Promise<boolean>> };
const weekRuns = (state.__weekRuns ??= new Map());

/** Room for a long question with a whole script pasted in. Everything asked goes into an AI prompt. */
const MAX_QUESTION_CHARS = 8000;

export async function POST(request: Request) {
  const denied = await rejectIfNoAccess();
  if (denied) return denied;
  const claims = await getSignedInClaims();
  const limited = rejectIfTooMany(request, "ask", claims?.userId);
  if (limited) return limited;

  try {
    const body = (await readJson(request)) as Partial<StrategicQuestion> & { planId?: string; waiting?: boolean };

    // Validate input
    if (!body.sessionId || !body.question || typeof body.sessionId !== "string" || typeof body.question !== "string") {
      return NextResponse.json(
        { error: "Missing sessionId or question" },
        { status: 400 }
      );
    }
    if (body.question.length > MAX_QUESTION_CHARS) {
      return NextResponse.json(
        { error: `That's too long for one question. Please keep it under ${MAX_QUESTION_CHARS.toLocaleString("en-IN")} characters.` },
        { status: 400 }
      );
    }

    const { sessionId, question } = body;
    // The tab it was asked from; the built-in strategy prompts belong to no tab.
    const section: AskSection | undefined = isBuiltInPrompt(question) ? undefined : body.section === "content" ? "content" : "strategy";
    console.log(`\n[PIPELINE] Strategic question received (Session: ${sessionId})`);
    console.log(`[PIPELINE] Question: "${question}"`);

    const session = await getSession(sessionId);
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
    const signedIn = Boolean(claims);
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
      return await answerAndSave(session, sessionId, question, signedIn, section, typeof body.planId === "string" ? body.planId : undefined, body.waiting === true);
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
  section: AskSection | undefined,
  planId: string | undefined,
  waiting: boolean
) {
  // Checked by the caller already; repeated so TypeScript knows both are there.
  if (!session.companyIntelligence || !session.marketIntelligence) {
    return NextResponse.json({ error: "Intelligence data is incomplete. Please re-run the gathering pipeline." }, { status: 500 });
  }

  /** A short reply that needs no model call, saved like any other. */
  const ready = async (reply: string, queryIntent: string) => {
    const now = new Date().toISOString();
    await addMessagesToSession(sessionId, [
      { id: `msg_u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, role: "user", content: question, timestamp: now, section },
      { id: `msg_a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, role: "assistant", content: reply, timestamp: now, section, followUpQuestions: [], queryIntent },
    ]);
    if (!signedIn) return NextResponse.json({ locked: true });
    const response: AskResponse = {
      answer: { question, answer: reply, confidence: "high", followUpQuestions: [], generatedAt: now, queryIntent },
      messages: session.messages?.map(humanizeMessage),
    };
    return NextResponse.json(response);
  };

  // Capture conversation history before this turn. A question from a tab sees the strategies and
  // that tab's own questions, not the other tabs' (src/lib/intelligence/plan.ts historyFor).
  const allMessages: ChatMessage[] = session.messages ? [...session.messages] : [];
  const priorHistory: ChatMessage[] = section ? historyFor(allMessages, section) : allMessages;

  // What the tab shows (the plan, the scripts), for an answer about it
  const strategies = strategyAnswers(allMessages);
  const shown = strategies.find((s) => s.message.id === planId) ?? strategies.at(-1);
  const hasScripts = (shown?.message.scripts?.length ?? 0) > 0;

  // "ok", "thanks", "hi": not questions, so a short reply (it used to cost a full answer, and an
  // "ok" after an offer once wrote a whole set of scripts).
  if (section && isSmallTalk(question)) return ready(smallTalkReply(question, section, hasScripts), "small_talk");

  // The next week: its plan and its scripts, written together and saved for both tabs, so the Excel
  // download has the whole week under the ones before it.
  if (section && shown && isNextWeekRequest(question)) {
    if (section === "content" && !hasScripts) {
      return ready('Slide "Write my scripts" at the top of this page first. Once this week\'s set is there, ask me for another week and I\'ll build on it.', "small_talk");
    }
    const key = `${sessionId}:${shown.message.id}`;
    let run = weekRuns.get(key);
    if (!run && !waiting) {
      run = writeNextWeek(session, sessionId, question, shown.message, allMessages, section).finally(() => weekRuns.delete(key));
      weekRuns.set(key, run);
    }
    if (run) {
      const written = await settleWithin(run);
      if (!written.done) return NextResponse.json({ writing: true }, { status: 202 });
      if (!written.value) return NextResponse.json({ error: "Loopy couldn't write the next week just now (the AI service is busy). Please try again in a moment.", retryable: true }, { status: 503 });
    }
    // Read again: a run this request joined saved its answers after the session was read
    const messages = (await getSession(sessionId))?.messages ?? [];
    const ofWeek = messages.filter((m) => m.role === "assistant" && m.week?.strategyId === shown.message.id);
    const answer = ofWeek.findLast((m) => m.section === section) ?? ofWeek.at(-1);
    // It ended between two looks, without a week
    if (!answer || (!run && messages[messages.length - 1]?.queryIntent !== "next_week")) return NextResponse.json({ error: AI_BUSY, retryable: true }, { status: 503 });
    const response: AskResponse = {
      answer: { question, answer: answer.content, confidence: "high", followUpQuestions: [], generatedAt: answer.timestamp, queryIntent: "next_week" },
      messages: messages.map(humanizeMessage),
    };
    return NextResponse.json(response);
  }

  // The Strategy chat is for strategy only: content questions go to the Content section, where
  // their own question is waiting in the bar (SectionThread's button).
  if (section === "strategy") {
    const company = session.companyIntelligence;
    const sells = [session.onboardingInput?.coreOffer, company.industry, ...(company.products ?? [])].filter(Boolean).join(". ");
    if (isContentQuestion(question, sells)) return ready(contentRedirectReply(question, { sells, hasScripts }), CONTENT_REDIRECT);
  }
  // One set of scripts, written by the slider on the Content tab (so every tab has the same ones)
  if (section === "content" && shown && !hasScripts && isScriptSetRequest(question)) {
    return ready('Slide "Write my scripts" at the top of this page and I\'ll write the whole set for your plan. Then ask me to change anything in them.', "small_talk");
  }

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

  // ─── STEP 3: Web research (only for a factual question) and the Loop Launch frameworks that
  // fit it (RAG), at the same time: neither needs the other ───
  const [research, framework] = await Promise.all([
    analysis.needsWebResearch && analysis.searchQuery
      ? // Favour pages from the market this analysis researched (India for most businesses).
        researchQuestion(analysis.searchQuery, { country: session.marketIntelligence.research?.market.country })
      : null,
    retrieveFrameworkContext(question, {
      industry: session.companyIntelligence?.industry,
      pickedIndustry: session.onboardingInput?.industry,
      coreOffer: session.onboardingInput?.coreOffer,
    }),
  ]);
  const researchResults: TavilySearchResult[] = research?.results ?? [];
  const researchStatus: "success" | "no_results" | "failed" | "unconfigured" = research?.status ?? "unconfigured";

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

  // The strategy for a founder who chose when to start: its week runs from that day (Loopy is told
  // the order; alignWeek only moves the day names along if it wrote Monday first anyway), and the
  // answer keeps the date, so every tab, download and email can show each day's date.
  const chosen = session.onboardingInput?.startDate;
  const startDate = !section && isBuiltInPrompt(question) && isYmd(chosen) ? chosen : undefined;
  if (startDate) answer = { ...answer, answer: alignWeek(answer.answer, weekdayOf(startDate)) };

  // ─── STEP 5: Add the question and its answer to the saved conversation ───
  const assistantMessage: ChatMessage = {
    id: `msg_a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    role: "assistant",
    content: answer.answer,
    ...(startDate ? { startDate } : {}),
    timestamp: new Date().toISOString(),
    evidence: answer.evidence,
    sources: answer.sources,
    confidence: answer.confidence,
    followUpQuestions: answer.followUpQuestions,
    // Loopy may send a question to the Content section by itself: it gets the same button.
    queryIntent: section === "strategy" && isContentPointer(answer.answer) ? CONTENT_REDIRECT : analysis.intent,
    researchStatus: answer.researchStatus,
    ...(section ? { section } : {}),
  };
  await addMessagesToSession(sessionId, [userMessage, assistantMessage]);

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

/**
 * The next week of a strategy, in one AI call: what to do each day, and the scripts for its videos.
 * Each tab gets its own part as an answer (the plan on Strategy, the scripts on Content), the tab
 * it was asked from last, so that's the one the page shows arriving. False if it couldn't be written.
 */
async function writeNextWeek(
  session: NonNullable<Awaited<ReturnType<typeof getSession>>>,
  sessionId: string,
  question: string,
  strategy: ChatMessage,
  messages: ChatMessage[],
  section: AskSection
): Promise<boolean> {
  const weeks = contentWeeks(messages, strategy);
  const n = weekToWrite(weeks, section);
  // Planned in the Strategy chat before weeks came with scripts: keep that plan, write its scripts
  const planned = weeks.find((w) => w.n === n)?.days ?? [];

  let days: PlanDay[] = planned;
  let scripts: VideoScript[] = [];
  // A founder who chose when to start: week n runs on from that day, 7 days at a time
  const { startDate } = strategy;
  try {
    const before = planned.length ? planned : weeks.flatMap((w) => w.days);
    const raw = await writeVideoScripts({
      company: session.companyIntelligence!,
      market: session.marketIntelligence?.research?.market,
      strategy: stripDashes(strategy.content),
      days: before.map((d) => ({ day: d.day, title: d.title, task: d.task })),
      next: {
        week: n,
        planWeek: planned.length === 0,
        have: weeks.flatMap((w) => w.scripts).map((s) => ({ title: s.title, hook: s.hook })),
        ...(isYmd(startDate) ? { span: weekSpan(startDate, n) } : {}),
      },
    });
    if (!planned.length) days = cleanWeekDays(raw, startDate);
    scripts = cleanScripts(raw, days.length || 7);
  } catch (error) {
    console.warn(`[API] Couldn't write week ${n} for ${sessionId}:`, error instanceof Error ? error.message : String(error));
  }
  // The part they're waiting for has to be there
  if (section === "strategy" ? !days.length : !scripts.length) return false;

  const now = new Date().toISOString();
  const newPlan = days.length > 0 && !planned.length;
  // The answers name each day with its date when the plan has them ("Tuesday 29 Dec"); the saved days don't keep the dates
  const shownDays = withDates(days.length ? days : weeks[0].days, startDate, n);
  const parts: Record<AskSection, Pick<ChatMessage, "content" | "scripts" | "week"> | null> = {
    strategy: newPlan ? { content: weekPlanAnswer(shownDays, n, scripts.length), week: { n, strategyId: strategy.id, days } } : null,
    content: scripts.length ? { content: weekAnswer(scripts, n, shownDays, newPlan), scripts, week: { n, strategyId: strategy.id } } : null,
  };
  const id = () => `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const added: ChatMessage[] = [];
  for (const tab of section === "strategy" ? (["content", "strategy"] as const) : (["strategy", "content"] as const)) {
    const part = parts[tab];
    if (!part) continue;
    added.push(
      { id: `msg_u_${id()}`, role: "user", content: question, timestamp: now, section: tab },
      { id: `msg_a_${id()}`, role: "assistant", timestamp: now, section: tab, followUpQuestions: [], queryIntent: "next_week", ...part }
    );
  }
  await addMessagesToSession(sessionId, added);
  return true;
}
