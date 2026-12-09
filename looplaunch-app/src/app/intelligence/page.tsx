"use client";

import { useState, useEffect, useRef, useCallback, Suspense } from "react";
import { motion, AnimatePresence, MotionConfig } from "motion/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ChevronRight, Download, RotateCcw, Lock, X } from "lucide-react";
import type {
  AnalysisSection,
  ChatMessage,
  ContentTool,
  PipelineStatus,
  StatusResponse,
  StrategyPlan,
  VideoScript,
} from "@/lib/intelligence/types";
import { AnalysisMenu } from "@/components/intelligence/AnalysisMenu";
import { useMenuDocked } from "@/components/intelligence/menu-docked";
import { MindMapView, parseMindMap, type MindMapLink } from "@/components/intelligence/MindMap";
import { PlanReady } from "@/components/intelligence/PlanReady";
import { ContentTools } from "@/components/intelligence/ContentTools";
import { MiniTick } from "@/components/ui/MiniTick";
import { IntelligenceSidebar } from "@/components/intelligence/IntelligenceSidebar";
import { LoopyMascot } from "@/components/loopy/LoopyMascot";
import { LockedResults } from "@/components/intelligence/LockedResults";
import { LoopyPuzzle } from "@/components/loopy/LoopyPuzzle";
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
import { APP_HEADER_STYLE, PageTransition } from "@/components/app/PageTransition";
import { useAuthUser } from "@/lib/auth/use-auth-user";
import {
  dayName,
  mindMapFromPlan,
  nextDayIndex,
  planDaysFrom,
  planOf,
  sectionThread,
  sevenDayPrompt,
  strategyAnswers,
} from "@/lib/intelligence/plan";
import { MIN_PLAN_STEPS } from "@/lib/plan-email/plan";
import { AnalysisTabs } from "@/components/intelligence/workspace/AnalysisTabs";
import { StrategyTab, type StrategyFocus } from "@/components/intelligence/workspace/StrategyTab";
import { ContentTab, type ContentFocus } from "@/components/intelligence/workspace/ContentTab";
import { SectionThread } from "@/components/intelligence/workspace/SectionThread";
import { ASK_PLACEHOLDER, EASE_OUT, isSection } from "@/components/intelligence/workspace/tabs";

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

// ──────────────────────────────────────────────
// Main Intelligence Page Component
// ──────────────────────────────────────────────

/**
 * One analysis. While the research runs: the wait screen with Loopy's puzzle. When it's done:
 * the strategy as tabs (Strategy, Content, Mind map, Research), each with its own questions to
 * Loopy underneath. Built from the strategy answers in the conversation (lib/intelligence/plan.ts).
 */
function IntelligencePageContent() {
  const searchParams = useSearchParams();
  const router = useRouter();
  const sessionId = searchParams.get("session");
  const tabParam = searchParams.get("tab");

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
  // Messages already saved when the page opened; only the ones after them animate in.
  const [baseCount, setBaseCount] = useState<number | null>(null);
  // What's typed in the question bar, kept per tab
  const [drafts, setDrafts] = useState<Record<AnalysisSection, string>>({ strategy: "", content: "", mindmap: "", research: "" });
  const [isAsking, setIsAsking] = useState(false);
  // The tab the question being answered came from; null for a built-in strategy prompt
  const [askingFrom, setAskingFrom] = useState<AnalysisSection | null>(null);
  // Goes up on every question sent: the send button's arrow shoots up (SlingButton fireKey).
  const [sendCount, setSendCount] = useState(0);
  const [error, setError] = useState("");
  const [latestStreamingMsgId, setLatestStreamingMsgId] = useState<string | null>(null);
  // The content tools window, open at one tool (null: closed)
  const [contentTool, setContentTool] = useState<ContentTool | null>(null);

  // ─── Tabs ───
  const [tab, setTab] = useState<AnalysisSection>(isSection(tabParam) ? tabParam : "strategy");
  // Each tab keeps its own place on the page, so going to another tab and back doesn't lose your spot.
  const tabScroll = useRef<Partial<Record<AnalysisSection, number>>>({});
  const tabsRef = useRef<HTMLDivElement>(null);
  const tabMounted = useRef(false);
  const [strategyFocus, setStrategyFocus] = useState<StrategyFocus | null>(null);
  const [contentFocus, setContentFocus] = useState<ContentFocus | null>(null);
  const switchTab = (next: AnalysisSection) => {
    if (next === tab) return;
    tabScroll.current[tab] = window.scrollY;
    setTab(next);
    if (sessionId) router.replace(`/intelligence?session=${encodeURIComponent(sessionId)}&tab=${next}`, { scroll: false });
  };
  useEffect(() => {
    if (!tabMounted.current) {
      tabMounted.current = true;
      return;
    }
    // Back where you were on this tab; a tab not seen yet opens at its top (under the tab bar).
    const bar = tabsRef.current;
    const tabsTop = bar ? bar.getBoundingClientRect().top + window.scrollY - 56 : 0;
    const saved = tabScroll.current[tab];
    window.scrollTo({ top: saved ?? Math.min(window.scrollY, Math.max(0, tabsTop)), behavior: "instant" });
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
  // The ☰ sidebar's open state on wide screens: the page makes room for it.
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

  useEffect(() => {
    if (!sessionId) return;

    let isMounted = true;

    const poll = async () => {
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
              return data.messages!;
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
      }
    };

    poll();

    const interval = setInterval(() => {
      if (keepPollingRef.current) poll();
    }, 1500);

    return () => {
      isMounted = false;
      clearInterval(interval);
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

  // ─── Auto-resize textarea ───
  const handleTextareaInput = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    setDrafts((d) => ({ ...d, [tab]: e.target.value }));
    const target = e.target;
    target.style.height = "auto";
    target.style.height = `${Math.min(target.scrollHeight, 180)}px`;
    // Only scroll once the text hits the cap; below it a sub-pixel overflow shows a stray scrollbar
    target.style.overflowY = target.scrollHeight > 180 ? "auto" : "hidden";
  };

  // ─── Send Question ───
  /** `from`: the tab it's asked from (the open one by default), or null for a built-in strategy prompt. */
  const handleAsk = async (explicitQuestion?: string, from?: AnalysisSection | null) => {
    const section = from === null ? null : (from ?? tab);
    if (chatLocked) {
      askToLogIn("chat");
      return;
    }
    const questionText = (explicitQuestion ?? (section ? drafts[section] : "")).trim();
    if (!questionText || !sessionId || isAsking) return;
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

    if (inputRef.current) {
      inputRef.current.style.height = "auto";
      inputRef.current.style.overflowY = "hidden";
    }
    // The question lands at the end of its tab's thread: follow it there.
    if (section) window.setTimeout(() => document.getElementById(`thread-end-${section}`)?.scrollIntoView({ behavior: "smooth", block: "end" }), 80);

    try {
      const res = await fetch("/api/intelligence/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, question: questionText, section: section ?? undefined, planId: shownPlanRef.current }),
      });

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
        setMessages(data.messages);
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

  // ─── Lay each strategy out for the tabs (one AI call, saved with it) ───
  const [planState, setPlanState] = useState<Record<string, "loading" | "error">>({});
  const layOut = async (messageId: string) => {
    setPlanState((s) => ({ ...s, [messageId]: "loading" }));
    try {
      const res = await fetch("/api/intelligence/plan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, messageId, part: "plan" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.plan) throw new Error(data.error);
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
    const res = await fetch("/api/intelligence/plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sessionId, messageId, part: "scripts" }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !Array.isArray(data.scripts)) throw new Error(data.error || "Please slide again in a moment.");
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, scripts: data.scripts as VideoScript[] } : m)));
  };

  // ─── The Content tab's Instagram tools: captions, the hook lab, the profile score ───
  const askPlan = async (method: "POST" | "PATCH", body: Record<string, unknown>) => {
    const res = await fetch("/api/intelligence/plan", {
      method,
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
    const data = await askPlan("POST", { messageId, part: "captions" });
    if (Array.isArray(data.scripts)) setScripts(messageId, data.scripts);
  };
  const loadHooks = async (messageId: string, scriptId: string) => {
    const data = await askPlan("POST", { messageId, part: "hooks", scriptId });
    setMessages((prev) =>
      prev.map((m) =>
        m.id === messageId ? { ...m, scripts: m.scripts?.map((s) => (s.id === scriptId ? { ...s, hookOptions: data.hookOptions } : s)) } : m
      )
    );
  };
  const chooseHook = async (messageId: string, scriptId: string, index: number) => {
    const data = await askPlan("PATCH", { messageId, useHook: { scriptId, index } });
    if (Array.isArray(data.scripts)) setScripts(messageId, data.scripts);
  };
  const scoreProfile = async (messageId: string, text: string, images: Blob[]) => {
    const form = new FormData();
    form.append("sessionId", sessionId ?? "");
    form.append("messageId", messageId);
    form.append("text", text);
    images.forEach((img, i) => form.append("images", img, img instanceof File ? img.name : `screenshot-${i + 1}.jpg`));
    const res = await fetch("/api/intelligence/profile", { method: "POST", body: form });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.profileScore) throw new Error(data.error || "Please try again in a moment.");
    setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, profileScore: data.profileScore } : m)));
  };

  // ─── Ticking a day off (saved, so it's there on any device) ───
  const toggleDay = async (messageId: string, day: number, done: boolean) => {
    const before = messagesRef.current.find((m) => m.id === messageId)?.doneDays ?? [];
    const after = done ? [...new Set([...before, day])].sort((a, b) => a - b) : before.filter((d) => d !== day);
    const setDone = (days: number[]) => setMessages((prev) => prev.map((m) => (m.id === messageId ? { ...m, doneDays: days } : m)));
    setDone(after);
    try {
      const res = await fetch("/api/intelligence/plan", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, messageId, doneDays: after }),
      });
      if (!res.ok) throw new Error();
    } catch {
      setDone(before);
      toast("Couldn't save that", { description: "Check your connection and tick it again.", tone: "error" });
    }
  };

  // ─── Moving between tabs ───
  const openScript = (id: string) => {
    setContentFocus({ script: id, key: Date.now() });
    switchTab("content");
  };
  const openDay = (day: number) => {
    setStrategyFocus({ day, key: Date.now() });
    switchTab("strategy");
  };
  const openLink = (link: MindMapLink) => {
    if ("script" in link) return openScript(link.script);
    setStrategyFocus({ day: "day" in link ? link.day : undefined, section: "section" in link ? link.section : undefined, key: Date.now() });
    switchTab("strategy");
  };
  /** Starts a question in the open tab's bar ("About Tuesday (Film the Reel): ") */
  const askAbout = (prompt: string) => {
    setDrafts((d) => ({ ...d, [tab]: prompt }));
    window.setTimeout(() => {
      const input = inputRef.current;
      if (!input) return;
      input.focus();
      input.setSelectionRange(input.value.length, input.value.length);
    }, 60);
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

  // The moment the plan opens after the wait: a "Your plan is ready" card with the green tick.
  const [prevWaiting, setPrevWaiting] = useState(showInitialWait);
  const [planReady, setPlanReady] = useState(false);
  if (prevWaiting !== showInitialWait) {
    setPrevWaiting(showInitialWait);
    if (prevWaiting && !showInitialWait && hasAnswer) setPlanReady(true);
  }
  const hidePlanReady = useCallback(() => setPlanReady(false), []);
  const firstDay = planReady && plan?.days[0];

  // "Notify me when it's ready": a browser notification once the plan is ready, if the tab is in the background.
  const [notify, setNotify] = useState(false);
  const wasWaitingRef = useRef(showInitialWait);
  useEffect(() => {
    const wasWaiting = wasWaitingRef.current;
    wasWaitingRef.current = showInitialWait;
    if (!wasWaiting || showInitialWait || !hasAnswer) return;
    if (notify && document.visibilityState === "hidden" && "Notification" in window && Notification.permission === "granted") {
      new Notification("Your Loop Launch plan is ready", { body: `Loopy has written the 7-day strategy for ${companyName}.`, icon: "/icon.png" });
    }
    if (notify) toast("Your plan is ready", { description: `The 7-day strategy for ${companyName} is open.` });
  }, [showInitialWait, hasAnswer, notify, companyName]);

  const toggleNotify = async (on: boolean) => {
    if (!on) {
      setNotify(false);
      return;
    }
    if (!("Notification" in window)) {
      setNotify(true);
      toast("We'll tell you here", { description: "This browser can't show notifications, so watch for a message on this page.", tone: "info" });
      return;
    }
    const permission = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (permission === "denied") {
      setNotify(false);
      toast("Notifications are blocked", { description: "Allow them for this site in your browser settings, then try again.", tone: "error" });
      return;
    }
    setNotify(true);
    toast("We'll notify you", { description: "You can switch tabs; a notification arrives when the plan is written.", tone: "info" });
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
          mindMap: parseMindMap(msg.content, `${companyName} plan`),
          createdAt: msg.timestamp ? new Date(msg.timestamp) : new Date(),
        },
        builtIn || "answer"
      );
      setPdfDoneIndex(index);
      window.setTimeout(() => setPdfDoneIndex((v) => (v === index ? null : v)), 2600);
      toast("PDF downloaded", { description: "Your plan is in your downloads, with its mind map on the last page." });
    } catch (err) {
      console.error("[PDF] Couldn't make the PDF:", err);
      toast("Couldn't make the PDF", { description: "Please try again. If it keeps failing, copy the strategy instead.", tone: "error" });
    } finally {
      setPdfIndex(null);
    }
  };

  // ─── No Session ID Fallback ───
  if (!sessionId) {
    return (
      <div className="min-h-svh bg-[#09090B] text-[#F4F4F5] flex items-center justify-center p-4">
        <div className="w-full max-w-[400px] rounded-[20px] bg-[#111114] p-6 sm:p-8">
          <LoopyMascot size={44} />
          <h1 className="mt-4 text-[22px] leading-tight font-semibold tracking-[-0.01em]">No analysis open</h1>
          <p className="mt-2 text-[15px] leading-[1.5] text-[#B4B4BC]">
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
      : `${doneDays.filter((d) => d < plan.days.length).length} of ${plan.days.length} days done. Next up on ${dayName(plan.days[next].day)}: ${plan.days[next].title}.`;

  const scripts = selected?.message.scripts ?? [];
  const mindMap =
    selected && plan
      ? plan.days.length
        ? mindMapFromPlan(plan, selected.message.scripts, companyName)
        : parseMindMap(selected.message.content, `${companyName} plan`)
      : null;
  // The Content tab's questions open once there are scripts to ask about.
  const barVisible = showConversation && (tab !== "content" || scripts.length > 0);

  const thread = (section: AnalysisSection, hideStarters = false) => (
    <SectionThread
      section={section}
      turns={sectionThread(messages, section)}
      baseCount={baseCount}
      latestStreamingId={latestStreamingMsgId}
      isAsking={isAsking && askingFrom === section}
      busy={isAsking}
      copiedId={copiedId}
      onCopy={copyAnswer}
      onAsk={(q) => handleAsk(q, section)}
      hideStarters={hideStarters}
    />
  );

  const noStrategyYet = (
    <div className="pt-12 pb-24 flex flex-col items-center text-center max-w-md mx-auto w-full">
      <LoopyMascot size={72} className="mb-4" />
      <h2 className="text-[22px] leading-tight font-semibold text-[#F4F4F5] mb-2">Your research on {companyName} is ready</h2>
      <p className="text-[15px] text-[#B4B4BC] mb-6 leading-relaxed">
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

  return (
    <MotionConfig reducedMotion="user">
    <PageTransition>
    <div className="min-h-svh bg-[#09090B] text-[#F4F4F5] flex flex-col font-sans selection:bg-[#8B5CF6]/20 selection:text-[#F4F4F5]">
      {/* ─── Header ─── */}
      <header className="sticky top-0 z-40 h-14 bg-[#09090B] border-b border-[#1C1C21]" style={APP_HEADER_STYLE}>
        {/* Wide screens: edge to edge, so ☰ sits right above the sidebar it opens and closes */}
        <div className="h-full mx-auto max-w-[1148px] xl:max-w-none px-4 sm:px-6 xl:px-5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-2 min-w-0">
          <AnalysisMenu
            sessionId={sessionId}
            companyName={companyName}
            strategies={strategies.map((s) => ({ index: s.index, label: s.label }))}
            pdfIndex={pdfIndex}
            pdfDoneIndex={pdfDoneIndex}
            onDownloadPdf={downloadPdf}
            onOpenContent={setContentTool}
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
                    className="text-[#F4F4F5] underline underline-offset-2"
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
              <span className="ll-swap text-[14px] text-[#3F3F48]" aria-hidden="true">
                /
              </span>
              <span key={companyName} className="ll-swap text-[14px] font-medium text-[#F4F4F5] truncate sm:max-w-[320px]">
                {companyName}
              </span>
            </>
          )}
        </div>

        {/* While anything is running, say what; when it's done the header stays quiet */}
        <div className="flex items-center gap-3 sm:gap-4 shrink-0 whitespace-nowrap">
          {(showInitialWait || (status && status.status !== "ready" && status.status !== "error")) && (
            <div className="flex items-center gap-2 text-[13px] text-[#B4B4BC]">
              <span className="w-3.5 h-3.5 border-2 border-[#B4B4BC] border-t-transparent rounded-full animate-spin shrink-0" aria-hidden="true" />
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
          <AccountMenu loginNext={`/intelligence?session=${sessionId}`} />
        </div>
        </div>
      </header>

      {/* ─── Main Content Container ─── (each state rises in as it lands: .ll-page)
          Wide screens with the ☰ sidebar open: everything moves over by its width (SIDEBAR_WIDTH, 272px). */}
      <div className={`flex-1 flex flex-col transition-[padding] duration-300 ease-out ${menuDocked ? "xl:pl-[272px]" : ""}`}>
      <main className="ll-page relative flex-1 flex flex-col w-full max-w-[1148px] mx-auto px-4 sm:px-6">
        {!loaded && (
          // Only shows if the first status takes a moment; a quick answer goes straight to the right screen.
          <div className="my-auto flex justify-center py-24 text-[#B4B4BC]" style={{ animationDelay: "0.35s" }}>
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
              <p className="mt-2 text-[16px] leading-6 text-[#B4B4BC] max-w-[52ch]">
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
              <div className="w-full max-w-xl rounded-[20px] bg-[#111114] p-5 text-left">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <p className="text-[14px] text-[#F4F4F5] min-w-0 flex-1" aria-live="polite">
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
                    color="#D4D4D8"
                    background="#1C1C21"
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
          <div className="flex-1 flex flex-col pb-40">
            {/* Title row: the business, how far through the plan, and its actions */}
            <div className="pt-6 sm:pt-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
              <div className="min-w-0">
                <h1 className="text-[24px] leading-tight font-semibold tracking-[-0.02em] text-[#F4F4F5] [overflow-wrap:anywhere]">{companyName}</h1>
                {subline && (
                  <p key={subline} className="ll-swap mt-1 text-[15px] leading-snug text-[#B4B4BC]">
                    {subline}
                  </p>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {selected && (
                  <button
                    type="button"
                    onClick={() => downloadPdf(selected.index)}
                    disabled={pdfIndex !== null}
                    aria-busy={pdfIndex === selected.index}
                    className={`group ${SECONDARY_INLINE} h-9 disabled:opacity-60 disabled:cursor-progress`}
                  >
                    {pdfIndex === selected.index ? (
                      <span className="w-4 h-4 border-2 border-[#B4B4BC] border-t-transparent rounded-full animate-spin" aria-hidden="true" />
                    ) : pdfDoneIndex === selected.index ? (
                      <MiniTick size={16} />
                    ) : (
                      <Download className="w-4 h-4 text-[#B4B4BC] transition-transform duration-200 group-hover:translate-y-[2px]" aria-hidden="true" />
                    )}
                    <span key={pdfIndex === selected.index ? "busy" : pdfDoneIndex === selected.index ? "done" : "idle"} className="ll-swap">
                      {pdfIndex === selected.index ? "Making your PDF…" : pdfDoneIndex === selected.index ? "Downloaded" : "Download PDF"}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {/* Tabs: they stay under the header while you scroll */}
            <div ref={tabsRef} className="sticky short:static top-14 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 mt-5 bg-[#09090B] border-b border-[#1C1C21]">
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
                    >
                      {thread("strategy")}
                    </StrategyTab>
                  ) : (
                    <>
                      {noStrategyYet}
                      {thread("strategy")}
                    </>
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
                      onOpenTool={setContentTool}
                      onOpenDay={openDay}
                      onWriteCaptions={() => writeCaptions(selected.message.id)}
                      onLoadHooks={(scriptId) => loadHooks(selected.message.id, scriptId)}
                      onUseHook={(scriptId, index) => chooseHook(selected.message.id, scriptId, index)}
                      onScoreProfile={(text, images) => scoreProfile(selected.message.id, text, images)}
                    >
                      {thread("content", scripts.length === 0)}
                    </ContentTab>
                  ) : (
                    <p className="py-16 text-center text-[15px] text-[#B4B4BC]">Your scripts come once your strategy is written.</p>
                  ))}

                {tab === "mindmap" &&
                  (mindMap ? (
                    <>
                      <MindMapView key={selected?.message.id} data={mindMap} onOpenLink={openLink} />
                      {thread("mindmap")}
                    </>
                  ) : (
                    <p className="py-16 text-center text-[15px] text-[#B4B4BC]">The mind map comes once your strategy is written.</p>
                  ))}

                {tab === "research" && (
                  <>
                    {status.searchIntel ? (
                      <IntelligenceSidebar
                        variant="tab"
                        intel={status.searchIntel}
                        companyName={companyName}
                        sessionId={sessionId}
                        onAsk={(q) => handleAsk(q, "research")}
                        isAsking={isAsking}
                        onUnlock={() => askToLogIn("intel")}
                      />
                    ) : (
                      <section className="rounded-[20px] bg-[#111114] p-6">
                        <h2 className="text-[16px] font-semibold text-[#F4F4F5]">Search intel</h2>
                        <p className="mt-1 text-[14px] text-[#B4B4BC]">This analysis was made before Loop Launch saved its Google research, so there&apos;s nothing to show here.</p>
                      </section>
                    )}
                    {thread("research")}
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
            <h1 className="mt-4 text-[22px] leading-tight font-semibold text-[#F4F4F5]">
              {status?.status === "error" ? "The research didn't finish" : "We couldn't open this analysis"}
            </h1>
            <p className="mt-2 text-[15px] leading-[1.5] text-[#B4B4BC]">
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
            detail={firstDay ? `Day 1: ${firstDay.task}` : undefined}
            onDone={hidePlanReady}
          />
          <AnimatePresence initial={false}>
            {barVisible && (
              <motion.div
                key="bar"
                initial={{ y: "100%" }}
                animate={{ y: 0 }}
                exit={{ y: "100%" }}
                transition={{ type: "spring", stiffness: 380, damping: 36 }}
                className="bg-[#09090B] border-t border-[#1C1C21] px-4 py-3"
              >
                <div className="max-w-3xl mx-auto w-full">
                  {error && (
                    <div role="alert" className="mb-2 pl-3.5 pr-1.5 py-1.5 rounded-xl bg-[#1C1C21] text-[13px] text-[#F87171] flex items-center justify-between gap-2">
                      <span>{error}</span>
                      <button
                        type="button"
                        onClick={() => setError("")}
                        aria-label="Dismiss"
                        className="shrink-0 w-7 h-7 rounded-full flex items-center justify-center text-[#B4B4BC] hover:text-white hover:bg-[#2A2A30] transition-colors cursor-pointer"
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
                        className="w-full flex items-center gap-3 bg-[#1C1C21] hover:bg-[#232329] rounded-2xl pl-4 pr-2 py-2 text-left transition-colors cursor-pointer"
                      >
                        <Lock className="w-4 h-4 text-[#B4B4BC] shrink-0" aria-hidden="true" />
                        <span className="flex-1 text-[14px] text-[#B4B4BC]">Log in to ask Loopy follow-up questions</span>
                        <span className="shrink-0 inline-flex items-center h-8 px-4 rounded-full bg-[#F4F4F5] text-[#09090B] text-[13px] font-semibold">
                          Log in
                        </span>
                      </button>
                      <p className="text-[12px] text-[#8B8B94] mt-1.5 px-1 text-center sm:text-left">
                        Logging in also shows the search intel and saves this analysis to your History.
                      </p>
                    </>
                  ) : (
                    <>
                      <div className="relative flex items-end bg-[#1C1C21] border border-[#2E2E35] hover:border-[#3F3F48] focus-within:border-[#8B5CF6] rounded-2xl transition-colors">
                        <textarea
                          ref={inputRef}
                          rows={1}
                          value={drafts[tab]}
                          onChange={handleTextareaInput}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" && !e.shiftKey) {
                              e.preventDefault();
                              handleAsk();
                            }
                          }}
                          aria-label={ASK_PLACEHOLDER[tab].replace("…", "")}
                          placeholder={ASK_PLACEHOLDER[tab]}
                          disabled={isAsking}
                          className="w-full bg-transparent text-[#F4F4F5] text-[15px] pointer-coarse:text-[16px] placeholder:text-[#8B8B94] px-4 py-3 pr-14 resize-none overflow-y-hidden focus:outline-none min-h-[48px] max-h-[180px] leading-relaxed"
                        />

                        {/* React Bits SlingButton: tap to send, or pull it back like a slingshot and let go */}
                        <span className="absolute right-1 bottom-1 flex">
                          <SlingButton
                            onSend={() => handleAsk()}
                            disabled={!drafts[tab].trim() || isAsking}
                            ariaLabel="Send"
                            size={40}
                            gap={0}
                            strokeWidth={2}
                            padColor="#F4F4F5"
                            iconColor="#09090B"
                            accentColor="#8B5CF6"
                            wellColor="#1C1C21"
                            bandColor="#52525B"
                            particles={10}
                            fireKey={sendCount}
                          />
                        </span>
                      </div>

                      <p className="pointer-coarse:hidden text-[12px] text-[#8B8B94] mt-1.5 px-1 text-center sm:text-left">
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

      <ContentTools
        tool={contentTool}
        onToolChange={setContentTool}
        onClose={() => setContentTool(null)}
        sessionId={sessionId}
        companyName={companyName}
        onAsk={(prompt) => {
          switchTab("content");
          handleAsk(prompt, "content");
        }}
      />
    </div>
    </PageTransition>
    </MotionConfig>
  );
}

export default function IntelligencePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-svh bg-[#09090B] flex items-center justify-center">
          <div className="w-5 h-5 border-2 border-[#A1A1AA] border-t-transparent rounded-full animate-spin" />
        </div>
      }
    >
      <IntelligencePageContent />
    </Suspense>
  );
}
