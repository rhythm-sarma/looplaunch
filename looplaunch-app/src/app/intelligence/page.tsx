"use client";

import { useState, useEffect, useLayoutEffect, useRef, useCallback, Suspense } from "react";
import { motion, AnimatePresence, MotionConfig } from "motion/react";
import { useRouter, useSearchParams } from "next/navigation";
import dynamic from "next/dynamic";
import Link from "next/link";
import { ChevronRight, Download, RotateCcw, Lock, X } from "lucide-react";
import type {
  AnalysisSection,
  AskSection,
  ChatMessage,
  ContentIntel,
  ContentPreview,
  ContentTool,
  HookOption,
  PipelineStatus,
  ProfileScore,
  ScriptStatus,
  StatusResponse,
  StrategyPlan,
  VideoScript,
} from "@/lib/intelligence/types";
import { AnalysisMenu } from "@/components/intelligence/AnalysisMenu";
import { useMenuDocked } from "@/components/intelligence/menu-docked";
import { PlanReady } from "@/components/intelligence/PlanReady";
import { DownloadMenu } from "@/components/intelligence/workspace/DownloadMenu";
import { ProgressButton, type ProgressState } from "@/components/ui/ProgressButton";
import { IntelligenceSidebar } from "@/components/intelligence/IntelligenceSidebar";
import { LoopyMascot } from "@/components/loopy/LoopyMascot";
import { LockedResults } from "@/components/intelligence/LockedResults";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import BellToggle from "@/components/reactbits/BellToggle";
import SlingButton from "@/components/reactbits/SlingButton";
import { ResearchProgress } from "@/components/intelligence/ResearchProgress";
import { toast } from "@/lib/toast";
import { AccountMenu } from "@/components/auth/AccountMenu";
import { LoginPrompt } from "@/components/auth/LoginPrompt";
import { LogoMenu } from "@/components/brand/LogoMenu";
import { PRIMARY_INLINE, SECONDARY_INLINE } from "@/components/ui/fields";
import { possessive } from "@/lib/intelligence/summary";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import { APP_HEADER_STYLE, PageTransition } from "@/components/app/PageTransition";
import { useAuthUser } from "@/lib/auth/use-auth-user";
import {
  dayLabel,
  followUpToDelete,
  mindMapFromPlan,
  nextDayIndex,
  planDaysFrom,
  planOf,
  putBack,
  sectionThread,
  sevenDayPrompt,
  statusOf,
  strategyAnswers,
  swapHook,
  withStatus,
  type ScriptOpening,
  type ThreadTurn,
} from "@/lib/intelligence/plan";
import { parseMindMap, type MindMapLink } from "@/lib/intelligence/mind-map";
import { createOptimisticSaves } from "@/lib/optimistic";
import { contentPreviewOf } from "@/lib/intelligence/content-preview";
import { contentWeeks } from "@/lib/intelligence/content-weeks";
import { matchScriptTarget, scriptChangeTargets, type ScriptTarget } from "@/lib/intelligence/script-change";
import { AI_BUSY, GIVE_UP_AFTER_MS, untilWritten } from "@/lib/intelligence/still-writing";
import {
  BACKGROUND_CHECK_MS,
  ON_SCREEN_CHECK_MS,
  backgroundTicks,
  notifyWanted,
  readyMessages,
  readyTag,
  rememberNotify,
  tabStore,
} from "@/lib/intelligence/notify-ready";
import { MIN_PLAN_STEPS } from "@/lib/plan-email/plan";
import { AnalysisTabs } from "@/components/intelligence/workspace/AnalysisTabs";
import { StrategyTab, type StrategyFocus } from "@/components/intelligence/workspace/StrategyTab";
import type { ContentFocus } from "@/components/intelligence/workspace/ContentTab";
import { SectionThread, type DeleteInfo } from "@/components/intelligence/workspace/SectionThread";
import { useSheetNotice } from "@/components/intelligence/workspace/sheet-notice";
import type { Origin } from "@/components/intelligence/workspace/ToolCards";
import { ASK_PLACEHOLDER, EASE_OUT, asksLoopy, isSection } from "@/components/intelligence/workspace/tabs";

// ──────────────────────────────────────────────
// Parts that load on their own
// ──────────────────────────────────────────────

// The page opens on the Strategy tab, so it comes with only that. The rest follows as soon as the
// plan is on screen and the browser has a moment (see "Bring in the other tabs"), or when it's needed.
const loadContentTab = () => import("@/components/intelligence/workspace/ContentTab");
const loadPostTab = () => import("@/components/intelligence/workspace/PostTab");
const loadMindMap = () => import("@/components/intelligence/MindMap");
const loadContentTools = () => import("@/components/intelligence/ContentTools");

const tabLoading = (label: string) =>
  function TabLoading() {
    return (
      <div className="flex justify-center py-24 text-soft">
        <LatticeLoader label={label} pattern="orbit" fontSize={14} />
      </div>
    );
  };

const ContentTab = dynamic(() => loadContentTab().then((m) => m.ContentTab), { ssr: false, loading: tabLoading("Opening your content") });
const PostTab = dynamic(() => loadPostTab().then((m) => m.PostTab), { ssr: false, loading: tabLoading("Opening your post tools") });
const MindMapView = dynamic(() => loadMindMap().then((m) => m.MindMapView), { ssr: false, loading: tabLoading("Drawing your mind map") });
const ContentTools = dynamic(() => loadContentTools().then((m) => m.ContentTools), { ssr: false });
const PlanTour = dynamic(() => import("@/components/tour/PlanTour").then((m) => m.PlanTour), { ssr: false });
const LoopyPuzzle = dynamic(() => import("@/components/loopy/LoopyPuzzle").then((m) => m.LoopyPuzzle), {
  ssr: false,
  // The room it takes, so the progress card below doesn't jump
  loading: () => <div className="w-full max-w-2xl mt-8 mb-8 min-h-[332px]" />,
});

// ──────────────────────────────────────────────
// Pipeline Stage Configuration
// ──────────────────────────────────────────────

/** Short words for the header while research runs. The wait screen shows the server's own statusMessage. */
const STAGE_LABELS: Record<PipelineStatus, string> = {
  idle: "Getting started",
  crawling_company: "Reading your website",
  crawling_competitors: "Searching Google",
  researching_market: "Searching Google",
  analyzing_company: "Profiling the business",
  analyzing_competitors: "Comparing competitors",
  analyzing_market: "Reading the market",
  diagnosing: "Writing the diagnosis",
  ready: "Strategy ready",
  error: "Research stopped",
};

const without = <T,>(record: Record<string, T>, key: string): Record<string, T> => Object.fromEntries(Object.entries(record).filter(([k]) => k !== key));
const isDayPlan = (m: ChatMessage) => planDaysFrom(m.content).length >= MIN_PLAN_STEPS;
const withoutIds = (list: ChatMessage[], ids: Set<string>) => (ids.size ? list.filter((m) => !ids.has(m.id)) : list);
/** A question shown before the server saved it (handleAsk), or an answer kept without the saved list: only on this page */
const onlyHere = (id: string) => id.startsWith("user-") || id.startsWith("assistant-");

// ──────────────────────────────────────────────
// Main Intelligence Page Component
// ──────────────────────────────────────────────

/**
 * One analysis. While the research runs: the wait screen with Loopy's puzzle. When it's done:
 * the strategy as tabs (Strategy, Mind map, Content, Research). Strategy and Content each have their
 * own questions to Loopy underneath; the mind map and Research only show things. Built from the strategy answers in the conversation (lib/intelligence/plan.ts).
 */
function IntelligencePageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const sessionId = searchParams.get("session");
  const tabParam = searchParams.get("tab");
  useSheetNotice(searchParams.get("sheet"));

  // Pipeline & Session state
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [isGathering, setIsGathering] = useState(true);
  const [companyName, setCompanyName] = useState<string>("Company");

  // The conversation: the strategies and every tab's questions
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const messagesRef = useRef<ChatMessage[]>([]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  // Questions and answers deleted on this page: a conversation the server sent before the delete
  // landed (an answer arriving, a poll) mustn't bring them back.
  const deletedRef = useRef(new Set<string>());
  // Messages already saved when the page opened; only the ones after them animate in.
  const [baseCount, setBaseCount] = useState<number | null>(null);
  // What's typed in the question bar, kept for each tab that has one
  const [drafts, setDrafts] = useState<Record<AskSection, string>>({ strategy: "", content: "" });
  const [isAsking, setIsAsking] = useState(false);
  // The tab the question being answered came from; null for a built-in strategy prompt
  const [askingFrom, setAskingFrom] = useState<AskSection | null>(null);
  // Goes up on every question sent: the send button's arrow shoots up (SlingButton fireKey).
  const [sendCount, setSendCount] = useState(0);
  const [error, setError] = useState("");
  const [latestStreamingMsgId, setLatestStreamingMsgId] = useState<string | null>(null);
  // The content tools window, open at one tool (null: closed)
  const [contentTool, setContentTool] = useState<ContentTool | null>(null);
  const [toolOrigin, setToolOrigin] = useState<Origin | null>(null);
  // The window stays once it has been opened, so it can animate closed
  const [toolsUsed, setToolsUsed] = useState(false);
  const openTool = (tool: ContentTool, origin?: Origin) => {
    setToolOrigin(origin ?? null);
    setContentTool(tool);
    setToolsUsed(true);
  };
  // What the tools found, for a first look on their cards: saved with the analysis, or just loaded by the window
  const [loadedPreview, setLoadedPreview] = useState<ContentPreview>();
  const onToolsLoaded = useCallback((content: ContentIntel) => setLoadedPreview(contentPreviewOf(content)), []);

  // ─── Tabs ───
  const [tab, setTab] = useState<AnalysisSection>(isSection(tabParam) ? tabParam : "strategy");
  /** The tab whose questions the bar asks. The mind map, More for your posts and Research only show things, so they have no bar. */
  const askTab = asksLoopy(tab) ? tab : null;
  const openedTab = useRef(tab);
  const [strategyFocus, setStrategyFocus] = useState<StrategyFocus | null>(null);
  const [contentFocus, setContentFocus] = useState<ContentFocus | null>(null);
  const switchTab = (next: AnalysisSection) => {
    if (next === tab) return;
    setTab(next);
    // A jump to a day or a script is for that one visit, and so is following a new answer as it's typed:
    // neither runs again when the tab is opened later.
    setStrategyFocus(null);
    setContentFocus(null);
    setLatestStreamingMsgId(null);
    if (sessionId) router.replace(`/intelligence?session=${encodeURIComponent(sessionId)}&tab=${next}`, { scroll: false });
  };
  // Every tab opens at the top of the page (the team's ask, 2026-12-19), before it's painted. A jump to
  // a script or a day scrolls on from there.
  useLayoutEffect(() => {
    if (openedTab.current === tab) return;
    openedTab.current = tab;
    window.scrollTo({ top: 0, behavior: "instant" });
  }, [tab]);

  const user = useAuthUser();
  const claimedRef = useRef<string | null>(null);

  // Signed-out visitors watch the research run, then have to log in to see the results: the
  // status API sends them only once they're signed in (and the ask API won't answer before).
  const hasAnswer = messages.some((m) => m.role === "assistant");
  const chatLocked = user === null;
  const locked = status?.locked === true;
  const strategyPending = status?.strategyPending === true;
  const [loginOpen, setLoginOpen] = useState(false);
  const [resultsPromptDismissed, setResultsPromptDismissed] = useState(false);
  const [loginReason, setLoginReason] = useState<"results" | "chat" | "intel">("chat");
  // The left sidebar's open state on wide screens: the page makes room for it.
  const [menuDocked] = useMenuDocked();
  const askToLogIn = (reason: "results" | "chat" | "intel") => {
    setLoginReason(reason);
    setLoginOpen(true);
  };
  const closeLogin = useCallback(() => {
    setLoginOpen(false);
    setResultsPromptDismissed(true);
  }, []);

  // Logged in with an anonymous analysis open: attach it to the account once, so it shows in History.
  useEffect(() => {
    if (!user || !sessionId || claimedRef.current === sessionId) return;
    claimedRef.current = sessionId;
    fetch("/api/intelligence/claim", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId }),
    }).catch(() => {});
  }, [user, sessionId]);
  const autoAskedRef = useRef(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // ─── Poll pipeline status & hydrate messages ───
  // Polling runs while the research runs, and after it while a first strategy someone already
  // asked for (before logging in, say) is still being written.
  const waitingForStrategy =
    !isGathering && status?.status === "ready" && !locked && !hasAnswer && !isAsking && (strategyPending || messages.length > 0);
  const keepPollingRef = useRef(true);
  useEffect(() => {
    keepPollingRef.current = isGathering || waitingForStrategy;
  }, [isGathering, waitingForStrategy]);
  // "Notify me" is on (see the wait screen), and a check on the research right now
  const notifyRef = useRef(false);
  const checkNowRef = useRef<() => void>(() => {});

  useEffect(() => {
    if (!sessionId) return;

    let isMounted = true;
    // One at a time: on a slow connection the next question waits for this answer
    let asking = false;

    const poll = async () => {
      asking = true;
      try {
        const res = await fetch(`/api/intelligence/status?sessionId=${sessionId}`);
        if (!res.ok) {
          if (isMounted) {
            setError("We couldn't find this analysis. It may have been deleted, or the link may be wrong.");
            setIsGathering(false);
          }
          return;
        }
        const data: StatusResponse = await res.json();
        if (!isMounted) return;

        setStatus(data);
        if (data.companyName) {
          setCompanyName(data.companyName);
        }

        // Hydrate conversation messages from persistent session store
        if (data.messages && data.messages.length > 0) {
          setBaseCount((b) => b ?? data.messages!.length);
          setMessages((prev) => {
            if (prev.length === 0 || data.messages!.length >= prev.length) {
              return withoutIds(data.messages!, deletedRef.current);
            }
            return prev;
          });
        }

        if (data.status === "ready") {
          setIsGathering(false);
        } else if (data.status === "error") {
          setError(data.error || "The research stopped before it finished.");
          setIsGathering(false);
        }
      } catch {
        // Retry on next interval cycle
      } finally {
        asking = false;
      }
    };

    poll();

    const check = () => {
      if (keepPollingRef.current && !asking) poll();
    };
    checkNowRef.current = check;
    const interval = setInterval(() => {
      // In a background tab with "Notify me" on, a worker checks instead: Chrome slows this timer there.
      if (!(document.hidden && notifyRef.current)) check();
    }, ON_SCREEN_CHECK_MS);
    // Back on the tab: check at once, not at the slowed timer's next turn.
    const onShow = () => {
      if (!document.hidden) check();
    };
    document.addEventListener("visibilitychange", onShow);

    return () => {
      isMounted = false;
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onShow);
      checkNowRef.current = () => {};
    };
  }, [sessionId]);

  // ─── The strategies, and the one the tabs show ───
  const strategies = strategyAnswers(messages);
  const newest = strategies.at(-1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // A strategy written later (a retry) opens as soon as it arrives.
  const [seenStrategies, setSeenStrategies] = useState(0);
  if (strategies.length !== seenStrategies) {
    if (seenStrategies > 0 && strategies.length > seenStrategies && newest) setSelectedId(newest.message.id);
    setSeenStrategies(strategies.length);
  }
  const selected = strategies.find((s) => s.message.id === selectedId) ?? newest;
  const plan = selected ? planOf(selected.message) : null;
  // The strategy on screen, for questions about it (read when one is sent, not during render)
  const shownPlanRef = useRef<string | undefined>(undefined);
  useEffect(() => {
    shownPlanRef.current = selected?.message.id;
  }, [selected?.message.id]);

  // ─── "Change Tuesday's script": the Content tab's chips. A new script offered in a card, then put into the plan ───
  const scriptTargets = selected ? scriptChangeTargets(messages, selected.message) : [];
  // The answer an option is being written into, and the one being put into the plan
  const [scriptWriting, setScriptWriting] = useState<string | null>(null);
  const [scriptApproving, setScriptApproving] = useState<string | null>(null);
  const [scriptErrors, setScriptErrors] = useState<Record<string, string>>({});
  const scriptBusy = scriptWriting !== null || scriptApproving !== null;
  /** Writes one option: the first, with the question and its card (`temp`: their copies shown meanwhile), or another. */
  const writeScriptOption = async (body: Record<string, unknown>, temp: string[] = []) => {
    let answerId = typeof body.messageId === "string" ? body.messageId : temp[1];
    // The saved copies take the place of what's shown, the question and its card the first time
    const adopt = (saved: unknown) => {
      if (!Array.isArray(saved) || saved.length === 0) return;
      const list = saved as ChatMessage[];
      const byId = new Map(list.map((m) => [m.id, m]));
      const swap = temp.length === 2 && list.length === 2 ? new Map([[temp[0], list[0]], [temp[1], list[1]]]) : null;
      setMessages((prev) => withoutIds(prev.map((m) => swap?.get(m.id) ?? byId.get(m.id) ?? m), deletedRef.current));
      if (swap) temp = [];
      const card = list.find((m) => m.scriptChange);
      if (card && card.id !== answerId) {
        answerId = card.id;
        setScriptWriting(card.id);
      }
    };
    const dropTemp = () => {
      const gone = new Set(temp);
      if (gone.size) setMessages((prev) => prev.filter((m) => !gone.has(m.id)));
      temp = [];
    };
    setScriptWriting(answerId);
    setScriptErrors((e) => without(e, answerId));
    try {
      const { ok, data } = await untilWritten<{ messages?: ChatMessage[]; error?: string; loginRequired?: boolean }>((pending) => {
        if (pending) adopt(pending.messages);
        return fetch("/api/intelligence/script-change", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(pending ? { sessionId, messageId: answerId, waiting: true } : { sessionId, ...body }),
        });
      });
      adopt(data.messages);
      if (ok) return;
      if (data.loginRequired) {
        dropTemp();
        askToLogIn("chat");
        return;
      }
      throw new Error(data.error || "Loopy couldn't write a new script just now. Please try again in a moment.");
    } catch (err) {
      const why = err instanceof TypeError ? "Couldn't reach Loop Launch. Check your connection and try again." : err instanceof Error ? err.message : "Please try again in a moment.";
      // Nothing was saved: the question goes, with a note why
      if (temp.length) {
        dropTemp();
        toast("Couldn't write a new script", { description: why, tone: "error" });
      } else setScriptErrors((e) => ({ ...e, [answerId]: why }));
    } finally {
      setScriptWriting(null);
    }
  };
  const askForNewScript = (target: ScriptTarget, question: string) => {
    if (!sessionId) return;
    setSendCount((n) => n + 1);
    const at = Date.now();
    const timestamp = new Date().toISOString();
    const temp = [`user-${at}`, `assistant-${at}`];
    const { strategyId, holderId, scriptId, week, day, dayLabel } = target;
    setMessages((prev) => [
      ...prev,
      { id: temp[0], role: "user", content: question, timestamp, section: "content" },
      { id: temp[1], role: "assistant", content: "", timestamp, section: "content", queryIntent: "script_change", scriptChange: { strategyId, holderId, scriptId, week, day, dayLabel, options: [] } },
    ]);
    window.setTimeout(() => document.getElementById("thread-end-content")?.scrollIntoView({ behavior: "smooth", block: "end" }), 80);
    void writeScriptOption({ holderId, scriptId, question }, temp);
  };
  const approveScript = async (answerId: string, option: number) => {
    if (!sessionId || scriptBusy) return;
    setScriptApproving(answerId);
    try {
      const res = await fetch("/api/intelligence/script-change", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, messageId: answerId, option }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !Array.isArray(data.messages)) throw new Error(typeof data.error === "string" ? data.error : "Please try again in a moment.");
      const saved = new Map((data.messages as ChatMessage[]).map((m) => [m.id, m]));
      setMessages((prev) => prev.map((m) => saved.get(m.id) ?? m));
      const day = saved.get(answerId)?.scriptChange?.dayLabel.split(/[ ,]/)[0];
      toast(day ? `${day}'s new script is in your plan` : "The new script is in your plan", { description: "The Content tab, Your 7 days and the mind map use it now." });
    } catch (err) {
      toast("Couldn't put it into your plan", {
        description: err instanceof TypeError ? "Check your connection and try again." : err instanceof Error ? err.message : "Please try again in a moment.",
        tone: "error",
      });
    } finally {
      setScriptApproving(null);
    }
  };

  // ─── The question bar grows with what's in it, typed or put there for them ───
  const draft = askTab ? drafts[askTab] : "";
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`;
    // Only scroll once the text hits the cap; below it a sub-pixel overflow shows a stray scrollbar
    el.style.overflowY = el.scrollHeight > 180 ? "auto" : "hidden";
  }, [draft, askTab]);

  // ─── Send Question ───
  /** `from`: the tab it's asked from (the open one by default), or null for a built-in strategy prompt. */
  const handleAsk = async (explicitQuestion?: string, from?: AskSection | null) => {
    const section = from === null ? null : (from ?? askTab ?? "strategy");
    if (chatLocked) {
      askToLogIn("chat");
      return;
    }
    const questionText = (explicitQuestion ?? (section ? drafts[section] : "")).trim();
    if (!questionText || !sessionId || isAsking) return;
    // One thing at a time: a new script is being written or put into the plan
    if (scriptBusy) {
      toast("Loopy is on a script", { description: "Send this when the new script is in.", tone: "info" });
      return;
    }
    // "Change Tuesday's script", picked from the chips or typed: a new script in a card, not a chat answer
    const scriptTarget = section === "content" ? matchScriptTarget(questionText, scriptTargets) : null;
    if (scriptTarget) {
      if (explicitQuestion === undefined) setDrafts((d) => ({ ...d, content: "" }));
      askForNewScript(scriptTarget, questionText);
      return;
    }

    setSendCount((n) => n + 1);

    const userMsgId = `user-${Date.now()}`;
    const optimisticUserMsg: ChatMessage = {
      id: userMsgId,
      role: "user",
      content: questionText,
      timestamp: new Date().toISOString(),
      ...(section ? { section } : {}),
    };

    setMessages((prev) => [...prev, optimisticUserMsg]);
    setIsAsking(true);
    setAskingFrom(section);
    setError("");
    if (explicitQuestion === undefined && section) setDrafts((d) => ({ ...d, [section]: "" }));

    // The question lands at the end of its tab's thread: follow it there.
    if (section) window.setTimeout(() => document.getElementById(`thread-end-${section}`)?.scrollIntoView({ behavior: "smooth", block: "end" }), 80);

    try {
      const ask = (waiting: boolean) =>
        fetch("/api/intelligence/ask", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ sessionId, question: questionText, section: section ?? undefined, planId: shownPlanRef.current, ...(waiting ? { waiting } : {}) }),
        });
      let res = await ask(false);
      // A whole week takes a while when Google's AI is slow: keep waiting for the same one
      const started = Date.now();
      while (res.status === 202 && (await res.clone().json()).writing) {
        if (Date.now() - started > GIVE_UP_AFTER_MS) {
          setError(AI_BUSY);
          return;
        }
        res = await ask(true);
      }

      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        if (res.status === 401 && errData.loginRequired) {
          // Signed out after the first answer: give the question back and ask them to log in.
          setMessages((prev) => prev.filter((m) => m.id !== userMsgId));
          if (section) setDrafts((d) => ({ ...d, [section]: questionText }));
          askToLogIn("chat");
          return;
        }
        setError(errData.error || "Loopy couldn't answer that. Please try again.");
        return;
      }

      const data = await res.json();

      if (data.pending || data.locked) {
        // Already being written (or saved for after login): polling brings it in.
        setMessages((prev) => prev.filter((m) => m.id !== userMsgId));
        setStatus((s) => (s ? { ...s, strategyPending: true } : s));
        return;
      }

      if (data.messages && Array.isArray(data.messages)) {
        setMessages(withoutIds(data.messages, deletedRef.current));
        const lastMsg = data.messages[data.messages.length - 1];
        if (lastMsg && lastMsg.role === "assistant") {
          setLatestStreamingMsgId(lastMsg.id || `stream-${Date.now()}`);
        }
      } else if (data.answer) {
        const newId = `assistant-${Date.now()}`;
        const assistantMsg: ChatMessage = {
          id: newId,
          role: "assistant",
          content: data.answer.answer,
          timestamp: new Date().toISOString(),
          evidence: data.answer.evidence,
          sources: data.answer.sources,
          confidence: data.answer.confidence,
          followUpQuestions: data.answer.followUpQuestions,
          researchStatus: data.answer.researchStatus,
          queryIntent: data.answer.queryIntent,
          ...(section ? { section } : {}),
        };
        setLatestStreamingMsgId(newId);
        setMessages((prev) => [...prev, assistantMsg]);
      }
    } catch {
      setError("Couldn't reach Loop Launch. Check your connection and try again.");
    } finally {
      setIsAsking(false);
      setAskingFrom(null);
    }
  };

  // ─── Generate the 7-day strategy as soon as research is ready ───
  const isReady = !isGathering && status?.status === "ready";
  useEffect(() => {
    if (!isReady || autoAskedRef.current || messages.length > 0 || strategyPending || user === undefined) return;
    autoAskedRef.current = true;
    if (locked) {
      // Signed out: the strategy is written while they log in and shown afterwards.
      fetch("/api/intelligence/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, question: sevenDayPrompt(companyName) }),
      }).catch(() => {});
      return;
    }
    // Starting the request is this effect's job; it shows the question right away.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    handleAsk(sevenDayPrompt(companyName), null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isReady, messages.length, strategyPending, locked, user]);

  // Something Loopy writes: it can take minutes when Google's AI is busy, so this asks again
  // until it's there, joining the same run each time.
  const writePart = async (body: Record<string, unknown>) => {
    const { ok, data } = await untilWritten((pending) =>
      fetch("/api/intelligence/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, ...body, ...(pending ? { waiting: true } : {}) }),
      })
    );
    if (!ok) throw new Error(typeof data.error === "string" ? data.error : "Please try again in a moment.");
    return data;
  };

  // ─── Lay each strategy out for the tabs (one AI call, saved with it) ───
  const [planState, setPlanState] = useState<Record<string, "loading" | "error">>({});
  const layOut = async (messageId: string) => {
    setPlanState((s) => ({ ...s, [messageId]: "loading" }));
    try {
      const data = await writePart({ messageId, part: "plan" });
      if (!data.plan) throw new Error();
      setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, plan: data.plan as StrategyPlan } : m)));
      setPlanState((s) => without(s, messageId));
    } catch {
      setPlanState((s) => ({ ...s, [messageId]: "error" }));
    }
  };
  // As soon as a strategy is written, and the first time an older analysis opens.
  const planToLayOut =
    isReady && !locked && user && selected && selected.message.plan?.source !== "ai" && !planState[selected.message.id] && isDayPlan(selected.message)
      ? selected.message.id
      : null;
  useEffect(() => {
    if (!planToLayOut) return;
    // Starting the request is this effect's job; it marks the strategy as loading straight away,
    // so it runs once per strategy.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    layOut(planToLayOut);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [planToLayOut]);

  // ─── Scripts, written when the founder slides for them ───
  const writeScripts = async (messageId: string) => {
    const data = await writePart({ messageId, part: "scripts" });
    if (!Array.isArray(data.scripts)) throw new Error("Please slide again in a moment.");
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, scripts: data.scripts as VideoScript[] } : m)));
  };

  // ─── The Content tab's Instagram tools: captions, the hook lab, the profile score ───
  const savePart = async (body: Record<string, unknown>) => {
    const res = await fetch("/api/intelligence/plan", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, ...body }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || "Please try again in a moment.");
    return data;
  };
  const setScripts = (messageId: string, scripts: VideoScript[]) =>
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, scripts } : m)));
  const writeCaptions = async (messageId: string) => {
    const data = await writePart({ messageId, part: "captions" });
    if (Array.isArray(data.scripts)) setScripts(messageId, data.scripts);
  };
  const loadHooks = async (messageId: string, scriptId: string) => {
    const data = await writePart({ messageId, part: "hooks", scriptId });
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, scripts: m.scripts?.map((s) => (s.id === scriptId ? { ...s, hookOptions: data.hookOptions as HookOption[] } : s)) } : m
      )
    );
  };
  // ─── Changes that show at once and save behind the scenes (lib/optimistic.ts) ───
  const [saves] = useState(createOptimisticSaves);
  const scriptNow = (messageId: string, scriptId: string) =>
    messagesRef.current.find((m) => m.id === messageId)?.scripts?.find((s) => s.id === scriptId);
  const changeScript = (messageId: string, scriptId: string, change: (s: VideoScript) => VideoScript) =>
    setMessages((prev) =>
      prev.map((m) => (m.id === messageId ? { ...m, scripts: m.scripts?.map((s) => (s.id === scriptId ? change(s) : s)) } : m))
    );
  const chooseHook = async (messageId: string, scriptId: string, index: number) => {
    const script = scriptNow(messageId, scriptId);
    if (!script || !swapHook(script, index)) throw new Error("That hook isn't there any more.");
    const { hook, onScreenText, hookOptions } = script;
    await saves.change<ScriptOpening>({
      key: `hook ${messageId} ${scriptId}`,
      current: { hook, onScreenText, hookOptions },
      apply: (opening) => swapHook(opening, index) ?? opening,
      save: () => savePart({ messageId, useHook: { scriptId, index } }),
      show: (opening) => changeScript(messageId, scriptId, (s) => ({ ...s, ...opening })),
    });
  };
  // The Content checklist
  const setScriptStatus = (messageId: string, scriptId: string, status: ScriptStatus) => {
    const script = scriptNow(messageId, scriptId);
    if (!script || statusOf(script) === status) return;
    saves
      .change<ScriptStatus>({
        key: `status ${messageId} ${scriptId}`,
        current: statusOf(script),
        apply: () => status,
        save: () => savePart({ messageId, scriptStatus: { scriptId, status } }),
        show: (next) => changeScript(messageId, scriptId, (s) => withStatus(s, next)),
      })
      .catch(() => toast("Couldn't save that", { description: "Check your connection and set the status again.", tone: "error" }));
  };
  const scoreProfile = async (messageId: string, text: string, images: Blob[], username?: string) => {
    const form = new FormData();
    form.append("sessionId", sessionId ?? "");
    form.append("messageId", messageId);
    form.append("text", text);
    if (username) form.append("username", username);
    images.forEach((img, i) => form.append("images", img, img instanceof File ? img.name : `screenshot-${i + 1}.jpg`));
    const { ok, data } = await untilWritten<{ run?: string; profileScore?: ProfileScore; error?: string }>((pending) =>
      pending?.run
        ? fetch(`/api/intelligence/profile?run=${encodeURIComponent(pending.run)}`, { cache: "no-store" })
        : fetch("/api/intelligence/profile", { method: "POST", body: form })
    );
    if (!ok || !data.profileScore) throw new Error(data.error || "Please try again in a moment.");
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, profileScore: data.profileScore } : m)));
  };

  // ─── Ticking a day off (saved, so it's there on any device) ───
  const toggleDay = (messageId: string, day: number, done: boolean) => {
    saves
      .change<number[]>({
        key: `days ${messageId}`,
        current: messagesRef.current.find((m) => m.id === messageId)?.doneDays ?? [],
        apply: (days) => (done ? [...new Set([...days, day])].sort((a, b) => a - b) : days.filter((d) => d !== day)),
        save: (days) => savePart({ messageId, doneDays: days }),
        show: (days) => setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, doneDays: days } : m))),
      })
      .catch(() => toast("Couldn't save that", { description: "Check your connection and tick it again.", tone: "error" }));
  };

  // ─── Moving between tabs ───
  const openScript = (id: string) => {
    switchTab("content");
    setContentFocus({ script: id, key: Date.now() });
  };
  const openDay = (day: number) => {
    switchTab("strategy");
    setStrategyFocus({ day, key: Date.now() });
  };
  const openLink = (link: MindMapLink) => {
    if ("script" in link) return openScript(link.script);
    if (link.tab === "content") return switchTab("content");
    switchTab("strategy");
    setStrategyFocus({
      day: "day" in link ? link.day : undefined,
      section: "section" in link ? link.section : undefined,
      part: "part" in link ? link.part : undefined,
      key: Date.now(),
    });
  };
  /** Starts a question in a tab's bar ("About Tuesday (Film the Reel): ") */
  const askAbout = (prompt: string, section: AskSection = askTab ?? "strategy") => {
    setDrafts((d) => ({ ...d, [section]: prompt }));
    window.setTimeout(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }, 60);
  };
  /** From the Strategy chat's "ask me in the Content section": there, with their question ready to send */
  const openContent = (question?: string) => {
    switchTab("content");
    if (question) askAbout(question, "content");
  };

  // ─── The wait: research, then the first strategy, then laying it out ───
  // Nothing about the analysis is known until the first status answers: show a quiet loader, not
  // the research wait screen (a finished analysis would flash "Researching Company" first).
  const loaded = status !== null || Boolean(error);
  const firstWait =
    loaded && (isGathering || (isReady && !locked && !hasAnswer && (isAsking || messages.length === 0 || waitingForStrategy) && !error));
  // The strategy written during this visit keeps the wait screen up while Loopy lays it out, so the
  // Strategy tab opens complete. Older analyses open straight away and lay out in the tab.
  const [prevFirstWait, setPrevFirstWait] = useState(firstWait);
  const [wroteId, setWroteId] = useState<string | null>(null);
  const justWrote = prevFirstWait && !firstWait && hasAnswer;
  if (prevFirstWait !== firstWait) {
    setPrevFirstWait(firstWait);
    if (justWrote && newest) setWroteId(newest.message.id);
  }
  const layingOut =
    Boolean(newest) &&
    (justWrote || wroteId === newest!.message.id) &&
    newest!.message.plan?.source !== "ai" &&
    planState[newest!.message.id] !== "error" &&
    isDayPlan(newest!.message);
  const showInitialWait = firstWait || layingOut;
  const showConversation = isReady && !locked && !showInitialWait;

  // ─── Bring in the other tabs ───
  // Once the plan is on screen and the browser is idle, so opening them is instant.
  useEffect(() => {
    if (!showConversation) return;
    const load = () => void Promise.all([loadContentTab(), loadPostTab(), loadMindMap(), loadContentTools()]).catch(() => {});
    // Safari has no requestIdleCallback
    if (!("requestIdleCallback" in window)) {
      const timer = setTimeout(load, 1500);
      return () => clearTimeout(timer);
    }
    const idle = requestIdleCallback(load, { timeout: 4000 });
    return () => cancelIdleCallback(idle);
  }, [showConversation]);

  // The moment the plan opens after the wait: a "Your plan is ready" card with the green tick.
  const [prevWaiting, setPrevWaiting] = useState(showInitialWait);
  const [planReady, setPlanReady] = useState(false);
  if (prevWaiting !== showInitialWait) {
    setPrevWaiting(showInitialWait);
    if (prevWaiting && !showInitialWait && hasAnswer) setPlanReady(true);
  }
  const hidePlanReady = useCallback(() => setPlanReady(false), []);
  const firstDay = planReady && plan?.days[0];

  // "Notify me when it's ready": a browser notification once the plan is ready, if the tab is in the
  // background (lib/intelligence/notify-ready.ts). The choice is kept for this tab, per analysis, so a
  // reload or a remount during the wait still notifies.
  const [notify, setNotify] = useState(false);
  useEffect(() => {
    // The tab's storage is only there in the browser, so it's read after the first render.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setNotify(notifyWanted(tabStore(), sessionId));
  }, [sessionId]);
  useEffect(() => {
    notifyRef.current = notify;
  }, [notify]);
  const chooseNotify = (on: boolean) => {
    setNotify(on);
    rememberNotify(tabStore(), sessionId, on);
  };

  // While they wait in another tab, a worker keeps checking on the research every few seconds.
  useEffect(() => {
    if (!notify || !showInitialWait) return;
    let stop: (() => void) | null = null;
    const follow = () => {
      if (document.hidden && !stop) {
        stop = backgroundTicks(BACKGROUND_CHECK_MS, () => checkNowRef.current());
      } else if (!document.hidden && stop) {
        stop();
        stop = null;
      }
    };
    follow();
    document.addEventListener("visibilitychange", follow);
    return () => {
      document.removeEventListener("visibilitychange", follow);
      stop?.();
    };
  }, [notify, showInitialWait]);

  // The moment the wait ends: one notification per analysis (its tag), and clicking it brings this tab forward.
  const wasWaitingRef = useRef(showInitialWait);
  const notifiedRef = useRef<string | null>(null);
  useEffect(() => {
    const wasWaiting = wasWaitingRef.current;
    wasWaitingRef.current = showInitialWait;
    if (!wasWaiting || showInitialWait || !hasAnswer || !sessionId || notifiedRef.current === sessionId) return;
    const send = readyMessages({
      asked: notify,
      hidden: document.hidden,
      permission: "Notification" in window ? Notification.permission : "unsupported",
    });
    if (!send.toast) return;
    notifiedRef.current = sessionId;
    rememberNotify(tabStore(), sessionId, false);
    if (send.notification) {
      try {
        const note = new Notification("Your Loop Launch plan is ready", {
          body: `Loopy has written the 7-day strategy for ${companyName}.`,
          icon: "/icon.png",
          tag: readyTag(sessionId),
        });
        note.onclick = () => {
          window.focus();
          note.close();
        };
      } catch {
        // Some phone browsers only notify from a service worker; the toast still says it's ready.
      }
    }
    toast("Your plan is ready", { description: `The 7-day strategy for ${companyName} is open.` });
  }, [showInitialWait, hasAnswer, notify, companyName, sessionId]);

  const toggleNotify = async (on: boolean) => {
    if (!on) {
      chooseNotify(false);
      return;
    }
    if (!("Notification" in window)) {
      chooseNotify(true);
      toast("We'll tell you here", { description: "This browser can't show notifications, so watch for a message on this page.", tone: "info" });
      return;
    }
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission === "denied") {
      chooseNotify(false);
      toast("Notifications are blocked", { description: "Allow them for this site in your browser settings, then try again.", tone: "error" });
      return;
    }
    chooseNotify(true);
    if (permission === "granted") {
      toast("Notifications are on", { description: "You can switch tabs; one arrives when the plan is written.", tone: "info" });
    } else {
      // They closed the browser's question without answering
      toast("We'll tell you here", { description: "Notifications weren't allowed, so watch for a message on this page.", tone: "info" });
    }
  };

  // Small wins get the green tick for a moment: a copied answer, a saved PDF.
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [pdfDoneIndex, setPdfDoneIndex] = useState<number | null>(null);

  const copyAnswer = async (answer: ChatMessage) => {
    try {
      await navigator.clipboard.writeText(answer.content);
      setCopiedId(answer.id);
      window.setTimeout(() => setCopiedId((v) => (v === answer.id ? null : v)), 1800);
      toast("Answer copied", { description: "Paste it into a doc or a message; headings and lists come with it." });
    } catch {
      toast("Couldn't copy", { description: "Your browser blocked the clipboard. Select the text and copy it instead.", tone: "error" });
    }
  };

  // "Download PDF": the strategy, what it's based on, and its mind map at the end. pdf-lib and the
  // fonts load only when someone asks (src/lib/intelligence/download-pdf.ts).
  const [pdfIndex, setPdfIndex] = useState<number | null>(null);
  const downloadPdf = async (index: number) => {
    const msg = messages[index];
    if (!msg || pdfIndex !== null) return;
    const ref = strategies.find((s) => s.index === index);
    const builtIn = ref && ref.label !== "strategy" ? ref.label : null;
    const asked = messages.slice(0, index).findLast((m) => m.role === "user");
    // A strategy with a week to show prints the way the tabs show it; anything else prints as written.
    const planned = ref ? planOf(msg) : null;
    const laidOut = planned && planned.days.length > 0 ? planned : null;
    setPdfIndex(index);
    try {
      const { downloadAnalysisPdf } = await import("@/lib/intelligence/download-pdf");
      await downloadAnalysisPdf(
        {
          companyName,
          website: status?.website,
          title: builtIn ? `Your ${builtIn} for ${companyName}` : `Loopy's answer for ${companyName}`,
          question: builtIn ? undefined : asked?.content,
          content: msg.content,
          evidence: msg.evidence,
          sources: msg.sources,
          // A strategy laid out as a plan prints the way the tabs show it: the plan, its scripts, the map.
          ...(laidOut ? { plan: laidOut, scripts: msg.scripts, doneDays: msg.doneDays } : {}),
          mindMap: laidOut ? mindMapFromPlan(laidOut, msg.scripts, companyName, msg.doneDays) : parseMindMap(msg.content, `${companyName} plan`),
          createdAt: msg.timestamp ? new Date(msg.timestamp) : new Date(),
        },
        builtIn || "answer"
      );
      setPdfDoneIndex(index);
      window.setTimeout(() => setPdfDoneIndex((v) => (v === index ? null : v)), 2600);
      toast("PDF downloaded", {
        description: laidOut
          ? `Your plan${msg.scripts?.length ? ", its scripts" : ""} and the mind map are in your downloads.`
          : "Your plan is in your downloads, with its mind map on the last page.",
      });
    } catch (err) {
      console.error("[PDF] Couldn't make the PDF:", err);
      toast("Couldn't make the PDF", { description: "Please try again. If it keeps failing, copy the strategy instead.", tone: "error" });
    } finally {
      setPdfIndex(null);
    }
  };

  // "Download Excel": what to do each day and every script, each week below the last. Made on the spot, no AI.
  const weeks = selected ? contentWeeks(messages, selected.message) : [];
  const [excelState, setExcelState] = useState<ProgressState>("idle");
  const downloadExcel = async () => {
    if (!weeks.length || excelState !== "idle") return;
    setExcelState("busy");
    try {
      const { downloadContentExcel } = await import("@/lib/intelligence/download-excel");
      await downloadContentExcel(weeks, companyName);
      setExcelState("done");
      window.setTimeout(() => setExcelState("idle"), 2600);
      const count = weeks.reduce((n, w) => n + w.scripts.length, 0);
      toast("Excel downloaded", {
        description: count
          ? `${weeks.length > 1 ? `${weeks.length} weeks, one below the other: what` : "What"} to do each day, and ${count} scripts. It opens in Google Sheets too.`
          : "What to do each day is in it. Write your scripts in Content, then download it again to add them.",
      });
    } catch (err) {
      console.error("[Excel] Couldn't make the file:", err);
      setExcelState("idle");
      toast("Couldn't make the Excel file", { description: "Please try again in a moment.", tone: "error" });
    }
  };

  // ─── Deleting a question with Loopy's answer, or an answer saved without one ───
  // Gone at once (the pair folds away), and back with a toast if the server says no.
  const deleteFollowUp = async (turn: ThreadTurn) => {
    const id = turn.question?.id ?? turn.answer?.id;
    const before = messagesRef.current;
    const ids = id ? followUpToDelete(before, id) : null;
    if (!id || !ids) {
      toast("Couldn't delete that", { description: "Only your own questions and Loopy's answers to them can be deleted.", tone: "error" });
      return;
    }
    const gone = new Set(ids);
    ids.forEach((i) => deletedRef.current.add(i));
    setMessages((prev) => prev.filter((m) => !gone.has(m.id)));
    // Messages saved before the page opened don't animate in, and now there are fewer of them
    const shift = baseCount === null ? 0 : before.slice(0, baseCount).filter((m) => gone.has(m.id)).length;
    if (shift) setBaseCount((b) => (b === null ? b : b - shift));
    if (onlyHere(id)) return;
    try {
      const res = await fetch("/api/intelligence/message/delete", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, messageId: id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : "Please try again in a moment.");
    } catch (err) {
      ids.forEach((i) => deletedRef.current.delete(i));
      setMessages((prev) => putBack(prev, before, ids));
      if (shift) setBaseCount((b) => (b === null ? b : b + shift));
      toast("Couldn't delete that", {
        description: err instanceof TypeError ? "Check your connection and try again." : err instanceof Error ? err.message : "Please try again in a moment.",
        tone: "error",
      });
    }
  };
  /** How many of Loopy's answers go with a question, and a later week that leaves the downloads with them */
  const deleteInfo = (turn: ThreadTurn): DeleteInfo | null => {
    const id = turn.question?.id ?? turn.answer?.id;
    const ids = id ? followUpToDelete(messagesRef.current, id) : null;
    if (!ids) return null;
    const answers = messagesRef.current.filter((m) => m.role === "assistant" && ids.includes(m.id));
    for (const answer of answers) {
      if (answer.week && answer.week.n > 1) return { answers: answers.length, week: { n: answer.week.n, part: answer.week.days?.length ? "plan" : "scripts" } };
      // A next week planned in the chat, before weeks came whole
      const old = weeks.find((w) => w.n > 1 && w.from.includes(answer.id));
      if (old) return { answers: answers.length, week: { n: old.n, part: "plan" } };
    }
    return { answers: answers.length };
  };

  // The file the Download button is making, or just made
  const pdfState: ProgressState = !selected ? "idle" : pdfIndex === selected.index ? "busy" : pdfDoneIndex === selected.index ? "done" : "idle";

  // ─── No Session ID Fallback ───
  if (!sessionId) {
    return (
      <div className="min-h-svh bg-page text-ink flex items-center justify-center p-4">
        <div className="w-full max-w-[400px] rounded-[12px] bg-surface p-6 sm:p-8">
          <LoopyMascot size={44} />
          <h1 className="mt-4 text-[22px] leading-tight font-semibold tracking-[-0.01em]">No analysis open</h1>
          <p className="mt-2 text-[15px] leading-[1.5] text-soft">
            This link doesn&apos;t point to an analysis. Open one from History, or start a new one.
          </p>
          <div className="mt-6 flex flex-wrap gap-2">
            <Link href="/new" className={PRIMARY_INLINE}>
              Start an analysis
            </Link>
            <Link href="/history" className={SECONDARY_INLINE}>
              Open History
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ─── What the title row says: how far through the plan they are ───
  const doneDays = selected?.message.doneDays ?? [];
  const next = plan ? nextDayIndex(plan, doneDays) : -1;
  const subline = !selected || !plan || plan.days.length === 0
    ? selected
      ? `Your ${selected.label}.`
      : undefined
    : next === -1
      ? `All ${plan.days.length} days of your ${selected.label} are done.`
      : `${doneDays.filter((d) => d < plan.days.length).length} of ${plan.days.length} days done. Next up on ${dayLabel(plan.days[next])}: ${plan.days[next].title}.`;

  const scripts = selected?.message.scripts ?? [];
  const mindMap =
    selected && plan
      ? plan.days.length
        ? mindMapFromPlan(plan, selected.message.scripts, companyName, selected.message.doneDays)
        : parseMindMap(selected.message.content, `${companyName} plan`)
      : null;
  // People ask Loopy on Strategy and Content (once there's a strategy to make content for).
  const barVisible = showConversation && askTab !== null && (askTab === "strategy" || Boolean(selected));

  const thread = (section: AskSection) => (
    <SectionThread
      section={section}
      turns={sectionThread(messages, section)}
      baseCount={baseCount}
      latestStreamingId={latestStreamingMsgId}
      isAsking={isAsking && askingFrom === section}
      busy={isAsking || scriptBusy}
      copiedId={copiedId}
      onCopy={copyAnswer}
      onAsk={(q) => handleAsk(q, section)}
      hasScripts={scripts.length > 0}
      onOpenContent={openContent}
      excel={weeks.length > 1 ? { weeks: weeks.length, answerIds: weeks[weeks.length - 1].from, state: excelState, onDownload: downloadExcel } : undefined}
      onDelete={user ? deleteFollowUp : undefined}
      deleteInfo={deleteInfo}
      scriptChange={
        section === "content"
          ? {
              chips: scriptTargets.map((t) => t.label),
              writingId: scriptWriting,
              approvingId: scriptApproving,
              errors: scriptErrors,
              onAnother: (answerId) => {
                if (!isAsking && !scriptBusy) void writeScriptOption({ messageId: answerId });
              },
              onApprove: approveScript,
            }
          : undefined
      }
    />
  );

  const noStrategyYet = (
    <div className="pt-12 pb-24 flex flex-col items-center text-center max-w-md mx-auto w-full">
      <LoopyMascot size={72} className="mb-4" />
      <h2 className="text-[22px] leading-tight font-semibold text-ink mb-2">Your research on {companyName} is ready</h2>
      <p className="text-[15px] text-soft mb-6 leading-relaxed">
        {isAsking && askingFrom === null ? "Loopy is writing your 7-day strategy." : "The 7-day strategy didn't come through. Try again, or ask your own question below."}
      </p>
      {isAsking && askingFrom === null ? (
        <LatticeLoader label="Writing your 7-day strategy" pattern="orbit" fontSize={14} />
      ) : (
        <button type="button" onClick={() => handleAsk(sevenDayPrompt(companyName), null)} disabled={isAsking} className={PRIMARY_INLINE}>
          Write my 7-day strategy
          <ChevronRight className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </div>
  );

  /** Beside the plan on computers only: smaller screens have the Research tab */
  const researchBeside = status?.searchIntel && (
    <IntelligenceSidebar
      intel={status.searchIntel}
      companyName={companyName}
      sessionId={sessionId}
      onAsk={(q, section) => {
        if (section === "content") switchTab("content");
        handleAsk(q, section);
      }}
      isAsking={isAsking}
      onUnlock={() => askToLogIn("intel")}
      hiddenBelowLg
    />
  );

  return (
    <MotionConfig reducedMotion="user">
    <PageTransition>
    <div className="min-h-svh bg-page text-ink flex flex-col font-sans selection:bg-violet/20 selection:text-ink">
      {/* ─── Header ─── */}
      <header className="sticky top-0 z-40 h-14 bg-page border-b border-edge" style={APP_HEADER_STYLE}>
        {/* Wide screens: edge to edge, so the menu button sits right above the sidebar it opens and closes */}
        <div className="h-full mx-auto max-w-[1148px] xl:max-w-none px-4 sm:px-6 xl:px-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 min-w-0">
          <AnalysisMenu
            sessionId={sessionId}
            companyName={companyName}
            strategies={strategies.map((s) => ({ index: s.index, label: s.label }))}
            pdfIndex={pdfIndex}
            pdfDoneIndex={pdfDoneIndex}
            onDownloadPdf={downloadPdf}
            excel={weeks.length ? { weeks: weeks.length, state: excelState, onDownload: downloadExcel } : undefined}
            onOpenContent={(tool, origin) => {
              // The window opens over the tools' own tab, so closing it lands on their cards
              switchTab("post");
              openTool(tool, origin);
            }}
            contentReady={isReady}
            onOpenMindMap={(index) => {
              const ref = strategies.find((s) => s.index === index);
              if (ref) setSelectedId(ref.message.id);
              switchTab("mindmap");
            }}
            onNeedLogin={() => askToLogIn("results")}
          />
          <LogoMenu
            wordmarkClassName="hidden sm:block"
            note={
              user === null ? (
                <>
                  This analysis isn&apos;t saved to an account yet.{" "}
                  <Link
                    href={`/login?next=${encodeURIComponent(`/intelligence?session=${sessionId}`)}`}
                    className="text-ink underline underline-offset-2"
                  >
                    Log in
                  </Link>{" "}
                  first if you want it in your History.
                </>
              ) : undefined
            }
          />
          {loaded && (
            <>
              <span className="ll-swap text-[14px] text-line-hover" aria-hidden="true">
                /
              </span>
              <span key={companyName} className="ll-swap text-[14px] font-medium text-ink truncate sm:max-w-[320px]">
                {companyName}
              </span>
            </>
          )}
        </div>

        {/* While anything is running, say what; when it's done the header stays quiet */}
        <div className="flex items-center gap-3 sm:gap-4 shrink-0 whitespace-nowrap">
          {(showInitialWait || (status && status.status !== "ready" && status.status !== "error")) && (
            <div className="flex items-center gap-2 text-[13px] text-soft">
              <span className="w-3.5 h-3.5 border-2 border-soft border-t-transparent rounded-full animate-spin shrink-0" aria-hidden="true" />
              {(() => {
                const label = layingOut ? "Laying out your plan" : isReady ? "Writing your 7-day strategy" : status ? STAGE_LABELS[status.status] : "Getting started";
                return (
                  <span key={label} className="ll-swap hidden sm:inline-block">
                    {label}
                  </span>
                );
              })()}
              <span className="sm:hidden">Working</span>
            </div>
          )}
          <ThemeToggle className="-mx-1" />
          <AccountMenu loginNext={`/intelligence?session=${sessionId}`} />
        </div>
        </div>
      </header>

      {/* ─── Main Content Container ─── (each state rises in as it lands: .ll-page)
          Wide screens with the left sidebar open: everything moves over by its width (SIDEBAR_WIDTH, 272px). */}
      <div className={`flex-1 flex flex-col transition-[padding] duration-300 ease-out ${menuDocked ? "xl:pl-[272px]" : ""}`}>
      <main className="ll-page relative flex-1 flex flex-col w-full max-w-[1148px] mx-auto px-4 sm:px-6">
        {!loaded && (
          // Only shows if the first status takes a moment; a quick answer goes straight to the right screen.
          <div className="my-auto flex justify-center py-24 text-soft" style={{ animationDelay: "0.35s" }}>
            <LatticeLoader label="Opening your analysis" pattern="orbit" fontSize={14} />
          </div>
        )}

        {/* ─── Pipeline Gathering State ─── (popLayout: the leaving wait screen fades without pushing the plan down) */}
        <AnimatePresence mode="popLayout">
          {showInitialWait && (
            <motion.div
              key="wait"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, transition: { duration: 0.25 } }}
              className="pt-12 sm:pt-16 pb-20 flex flex-col items-center text-center my-auto"
            >
              <h1 className="text-[26px] sm:text-[30px] leading-tight font-semibold tracking-[-0.02em] [text-wrap:balance]">
                {layingOut ? "Laying out your plan" : isReady ? "Writing your 7-day strategy" : `Researching ${companyName}`}
              </h1>
              <p className="mt-2 text-[16px] leading-6 text-soft max-w-[52ch]">
                {layingOut
                  ? `Your strategy for ${companyName} is written. Loopy is turning it into a plan you can work through, day by day.`
                  : isReady
                    ? `The research on ${companyName} is done. Loopy is turning it into a plan you can start this week.`
                    : "Loop Launch reads your website, then searches Google for your competitors, their ads and your buyers' questions. It takes a few minutes."}
              </p>

              {/* Loopy puzzle to play while the pipeline runs */}
              <LoopyPuzzle
                className="max-w-2xl mt-8 mb-8"
                messages={[
                  layingOut ? "Laying out your plan…" : isReady ? "Writing your 7-day strategy…" : status?.statusMessage || "Getting started…",
                  `Loopy is studying ${companyName}…`,
                ]}
              />

              {/* The same stages the dashboard and History show, with the server's own line for the step it's on */}
              <div className="w-full max-w-xl rounded-[12px] bg-surface p-5 text-left">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="text-[14px] text-ink min-w-0 flex-1" aria-live="polite">
                    {(() => {
                      const line = layingOut
                        ? "Strategy written. Laying it out day by day…"
                        : isReady
                          ? "Research done. Writing your 7-day strategy…"
                          : status?.statusMessage || "Getting started…";
                      return (
                        <span key={line} className="ll-swap block">
                          {line}
                        </span>
                      );
                    })()}
                  </p>
                  {/* React Bits BellToggle: rings, then unfurls into "Notifying you" */}
                  <BellToggle
                    offLabel="Notify me"
                    onLabel="Notifying you"
                    label="Notify me when the plan is ready"
                    pressed={notify}
                    onChange={toggleNotify}
                    size="sm"
                    color="var(--c-body)"
                    background="var(--c-field)"
                    onColor="#FFFFFF"
                    onBackground="#7C3AED"
                    radius={999}
                  />
                </div>
                <div className="mt-4">
                  <ResearchProgress status={status?.status} writing={isReady && !layingOut} layingOut={layingOut} companyName={companyName} />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* ─── Results ready, signed out: log in to see them ─── */}
        {isReady && locked && (
          <LockedResults
            companyName={companyName}
            counts={status?.searchIntel?.counts}
            onLogIn={() => askToLogIn("results")}
          />
        )}

        {/* ─── The plan, as tabs ─── */}
        {showConversation && status && (
          <div className={`flex-1 flex flex-col ${askTab ? "pb-40" : tab === "mindmap" ? "pb-6" : "pb-16"}`}>
            {/* Title row: the business, how far through the plan, and its actions */}
            <div className="pt-6 sm:pt-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
              <div className="min-w-0">
                <h1 className="text-[24px] leading-tight font-semibold tracking-[-0.02em] text-ink [overflow-wrap:anywhere]">{companyName}</h1>
                {subline && (
                  <p key={subline} className="ll-swap mt-1 text-[15px] leading-snug text-soft">
                    {subline}
                  </p>
                )}
              </div>
              {selected && (
                <div data-tour="download">
                {plan?.days.length || scripts.length > 0 ? (
                  <DownloadMenu
                    state={pdfState !== "idle" ? pdfState : excelState}
                    disabled={pdfIndex !== null}
                    hasScripts={scripts.length > 0}
                    weeks={weeks.length}
                    onPdf={() => downloadPdf(selected.index)}
                    onExcel={downloadExcel}
                    sheetUrl={
                      status.googleSheets
                        ? `/api/intelligence/sheet?${new URLSearchParams({ session: sessionId, strategy: selected.message.id })}`
                        : undefined
                    }
                  />
                ) : (
                  // An older strategy without days has nothing to put in a table
                  <ProgressButton
                    state={pdfState}
                    label="Download PDF"
                    busyLabel="Making your PDF…"
                    doneLabel="Downloaded"
                    icon={<Download className="w-4 h-4 text-soft transition-transform duration-200 group-hover:translate-y-[2px]" aria-hidden="true" />}
                    onClick={() => downloadPdf(selected.index)}
                    seconds={2}
                    disabled={pdfIndex !== null}
                  />
                )}
                </div>
              )}
            </div>

            {/* Tabs: they stay under the header while you scroll */}
            <div data-tour-bar="" className="sticky short:static top-14 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 mt-5 bg-page border-b border-edge">
              <AnalysisTabs tab={tab} onChange={switchTab} />
            </div>

            <div role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`} className="pt-6">
              <motion.div key={tab} initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.26, ease: EASE_OUT }}>
                {tab === "strategy" &&
                  (selected && plan ? (
                    <StrategyTab
                      key={selected.message.id}
                      strategy={selected}
                      plan={plan}
                      planState={planState[selected.message.id]}
                      onRetryPlan={() => layOut(selected.message.id)}
                      onToggleDay={(day, done) => toggleDay(selected.message.id, day, done)}
                      scripts={selected.message.scripts}
                      onOpenScript={openScript}
                      onAskAbout={askAbout}
                      focus={strategyFocus}
                      aside={researchBeside}
                    >
                      {thread("strategy")}
                    </StrategyTab>
                  ) : (
                    <div className="flex items-start gap-6">
                      <div className="flex-1 min-w-0">
                        {noStrategyYet}
                        {thread("strategy")}
                      </div>
                      {researchBeside}
                    </div>
                  ))}

                {tab === "content" &&
                  (selected && plan ? (
                    <ContentTab
                      key={selected.message.id}
                      strategy={selected}
                      plan={plan}
                      onWriteScripts={() => writeScripts(selected.message.id)}
                      focus={contentFocus}
                      onAskAbout={askAbout}
                      onOpenDay={openDay}
                      onWriteCaptions={() => writeCaptions(selected.message.id)}
                      onLoadHooks={(scriptId) => loadHooks(selected.message.id, scriptId)}
                      onUseHook={(scriptId, index) => chooseHook(selected.message.id, scriptId, index)}
                      onSetStatus={(scriptId, status) => setScriptStatus(selected.message.id, scriptId, status)}
                    >
                      {thread("content")}
                    </ContentTab>
                  ) : (
                    <p className="py-16 text-center text-[15px] text-soft">Your scripts come once your strategy is written.</p>
                  ))}

                {tab === "mindmap" &&
                  (mindMap ? (
                    <MindMapView key={selected?.message.id} data={mindMap} onOpenLink={openLink} />
                  ) : (
                    <p className="py-16 text-center text-[15px] text-soft">The mind map comes once your strategy is written.</p>
                  ))}

                {tab === "post" && (
                  <PostTab
                    key={selected?.message.id}
                    preview={loadedPreview ?? status.contentPreview}
                    onOpenTool={openTool}
                    profile={
                      selected
                        ? {
                            score: selected.message.profileScore,
                            onScore: (text, images, username) => scoreProfile(selected.message.id, text, images, username),
                          }
                        : undefined
                    }
                  />
                )}

                {tab === "research" && (
                  <>
                    {status.searchIntel ? (
                      <IntelligenceSidebar
                        variant="tab"
                        intel={status.searchIntel}
                        companyName={companyName}
                        sessionId={sessionId}
                        onUnlock={() => askToLogIn("intel")}
                      />
                    ) : (
                      <section className="rounded-[12px] bg-surface p-6">
                        <h2 className="text-[16px] font-semibold text-ink">Search intel</h2>
                        <p className="mt-1 text-[14px] text-soft">This analysis was made before Loop Launch saved its Google research, so there&apos;s nothing to show here.</p>
                      </section>
                    )}
                  </>
                )}
              </motion.div>
            </div>
          </div>
        )}

        {/* ─── Error State ─── */}
        {!isGathering && (status?.status === "error" || (Boolean(error) && status?.status !== "ready")) && (
          <div className="py-16 flex flex-col items-center my-auto text-center max-w-md mx-auto">
            <LoopyMascot size={56} />
            <h1 className="mt-4 text-[22px] leading-tight font-semibold text-ink">
              {status?.status === "error" ? "The research didn't finish" : "We couldn't open this analysis"}
            </h1>
            <p className="mt-2 text-[15px] leading-[1.5] text-soft">
              {error || status?.error || "Something went wrong while loading it. Please try again."}
            </p>
            <div className="mt-6 flex flex-wrap justify-center gap-2">
              <Link href="/new" className={PRIMARY_INLINE}>
                <RotateCcw className="w-4 h-4" aria-hidden="true" />
                Start a new analysis
              </Link>
              <Link href="/" className={SECONDARY_INLINE}>
                Back to home
              </Link>
            </div>
          </div>
        )}
      </main>
      </div>

      {/* ─── The open tab's question bar, fixed at the bottom ─── */}
      {showConversation && (
        <div className={`fixed bottom-0 left-0 right-0 z-30 transition-[left] duration-300 ease-out ${menuDocked ? "xl:left-[272px]" : ""}`}>
          <PlanReady
            show={planReady}
            title={`Your plan for ${companyName} is ready`}
            detail={firstDay ? `Day 1${firstDay.date ? `, ${dayLabel(firstDay)}` : ""}: ${firstDay.task}` : undefined}
            onDone={hidePlanReady}
          />
          <AnimatePresence initial={false}>
            {barVisible && askTab && (
              <motion.div
                key="bar"
                data-tour-foot=""
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ type: "spring", stiffness: 380, damping: 36 }}
                className="bg-page border-t border-edge px-4 py-3"
              >
                <div data-tour="ask" className="max-w-3xl mx-auto w-full">
                  {error && (
                    <div role="alert" className="mb-2 pl-3.5 pr-1.5 py-1.5 rounded-lg bg-field text-[13px] text-danger flex items-center justify-between gap-2">
                      <span>{error}</span>
                      <button
                        type="button"
                        onClick={() => setError("")}
                        aria-label="Dismiss"
                        className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-soft hover:text-strong hover:bg-hover-strong transition-colors cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  )}

                  {chatLocked ? (
                    <>
                      <button
                        type="button"
                        onClick={() => askToLogIn("chat")}
                        className="w-full flex items-center gap-3 bg-field hover:bg-hover rounded-xl pl-4 pr-2 py-2 text-left transition-colors cursor-pointer"
                      >
                        <Lock className="w-4 h-4 text-soft shrink-0" aria-hidden="true" />
                        <span className="flex-1 text-[14px] text-soft">Log in to ask Loopy follow-up questions</span>
                        <span className="shrink-0 inline-flex items-center h-8 px-4 rounded-full bg-ink text-page text-[13px] font-semibold">
                          Log in
                        </span>
                      </button>
                      <p className="text-[12px] text-muted mt-1.5 px-1 text-center sm:text-left">
                        Logging in also shows the search intel and saves this analysis to your History.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="relative flex items-end bg-field border border-line-strong hover:border-line-hover focus-within:border-soft rounded-xl transition-colors">
                        <textarea
                          ref={inputRef}
                          rows={1}
                          value={draft}
                          onChange={(e) => setDrafts((d) => ({ ...d, [askTab]: e.target.value }))}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              handleAsk();
                            }
                          }}
                          aria-label={ASK_PLACEHOLDER[askTab].replace("…", "")}
                          placeholder={ASK_PLACEHOLDER[askTab]}
                          disabled={isAsking}
                          className="w-full bg-transparent text-ink text-[15px] pointer-coarse:text-[16px] placeholder:text-muted px-4 py-3 pr-14 resize-none overflow-y-hidden focus:outline-none min-h-[48px] max-h-[180px] leading-relaxed"
                        />

                        {/* React Bits SlingButton: tap to send, or pull it back like a slingshot and let go */}
                        <span className="absolute right-1 bottom-1 flex">
                          <SlingButton
                            onSend={() => handleAsk()}
                            disabled={!draft.trim() || isAsking}
                            ariaLabel="Send"
                            size={40}
                            gap={0}
                            strokeWidth={2}
                            padColor="var(--c-ink)"
                            iconColor="var(--c-page)"
                            accentColor="var(--c-violet)"
                            wellColor="var(--c-field)"
                            bandColor="var(--c-faint)"
                            particles={10}
                            fireKey={sendCount}
                          />
                        </span>
                      </div>

                      <p className="pointer-coarse:hidden text-[12px] text-muted mt-1.5 px-1 text-center sm:text-left">
                        Press Enter to send, Shift + Enter for a new line
                      </p>
                    </>
                  )}
                </div>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}

      <LoginPrompt
        open={loginOpen || (isReady && locked && !resultsPromptDismissed)}
        onClose={closeLogin}
        next={`/intelligence?session=${sessionId}`}
        title={
          (isReady && locked && !resultsPromptDismissed) || loginReason === "results"
            ? "Log in to see your results"
            : loginReason === "intel"
              ? "Log in to see the search intel"
              : "Log in to keep chatting"
        }
        description={
          (isReady && locked && !resultsPromptDismissed) || loginReason === "results"
            ? `Your analysis of ${companyName} is ready. Log in to see your 7-day strategy and everything Loopy found. It's saved to your History too.`
            : loginReason === "intel"
              ? `See what ${possessive(companyName)} buyers ask Google, the ads running in this market, and who you're up against.`
              : `Log in to ask Loopy follow-up questions about ${companyName} and save this analysis to your History.`
        }
      />

      <PlanTour
        ready={showConversation && !planReady && Boolean(selected && plan?.days.length) && planState[selected?.message.id ?? ""] !== "loading"}
        companyName={companyName}
        hasScripts={scripts.length > 0}
        nextDay={plan?.days[next]}
        onTab={switchTab}
      />

      {toolsUsed && (
      <ContentTools
        tool={contentTool}
        onToolChange={setContentTool}
        onClose={() => setContentTool(null)}
        origin={toolOrigin}
        onLoaded={onToolsLoaded}
        sessionId={sessionId}
        companyName={companyName}
        onAsk={(prompt) => {
          switchTab("content");
          handleAsk(prompt, "content");
        }}
      />
      )}
    </div>
    </PageTransition>
    </MotionConfig>
  );
}

export default function IntelligencePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-svh bg-page flex items-center justify-center">
          <div className="w-5 h-5 border-2 border-quiet border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <IntelligencePageContent />
    </Suspense>
  );
}
