"use client";

import { useRef, useState } from "react";
import { motion, AnimatePresence, MotionConfig } from "motion/react";
import { ExternalLink, ChevronDown, Search, MessageCircle, RotateCcw, Lock, ImageOff } from "lucide-react";
import type { AskSection, CompetitorCategory, KeywordAdResult, SearchIntelCounts, SearchIntelView } from "@/lib/intelligence/types";
import { possessive } from "@/lib/intelligence/summary";
import Counter from "@/components/reactbits/Counter";

interface IntelligenceSidebarProps {
  /** Built on the server from stored research; switching tabs never searches again. */
  intel: SearchIntelView;
  companyName: string;
  sessionId: string;
  /** Asks Loopy about something here, on the tab it belongs to. Left out on the Research tab, which only shows the research. */
  onAsk?: (question: string, section: AskSection) => void;
  isAsking?: boolean;
  /** Opens the login pop-up from the locked sidebar. */
  onUnlock?: () => void;
  /** Below desktop width the page shows the conversation or this panel, not both: true while it's the conversation's turn. */
  hiddenBelowLg?: boolean;
  /** "column": a sticky column beside other content; "tab": the whole Research tab, full width, scrolling with the page */
  variant?: "column" | "tab";
}

type Tab = "questions" | "ads" | "competitors";
/** The Ads tab's lists: competitors' ads on Google search, competitors' ads on record, everyone else's, and the company's own */
type AdGroup = "competitor" | "library" | "other" | "own";

type QuickAnswer =
  | { state: "loading" }
  | { state: "done"; answer: string; tip?: string }
  | { state: "error"; message: string };

const CATEGORY_LABEL: Record<string, string> = {
  direct: "Direct rival",
  indirect: "Indirect",
  marketplace: "Marketplace",
  publisher: "Publisher",
};

const PURPOSE_LABEL: Record<string, string> = {
  competitor_discovery: "Finding competitors",
  competitor_ads: "Competitor ads",
  ad_library: "Ad Library",
  market_evidence: "Web research",
};

/** Host of a URL or of a Google "displayed link" such as "https://www.bestbuy.com › phones". */
function domainOf(url?: string): string {
  if (!url) return "";
  const host = url.trim().replace(/^https?:\/\//i, "").split(/[\s›/?#]/)[0] || "";
  return host.toLowerCase().replace(/^www\./, "");
}

/** Search snippets can carry markdown or page furniture; keep plain sentences. */
function plainText(text?: string): string {
  return (text || "").replace(/[#*_`>|]+/g, " ").replace(/\s+/g, " ").trim();
}

/** Only show a price when it actually looks like one ("From $799", "₹1,299", "$12/month"). */
function realPrice(p?: string): string | null {
  if (!p) return null;
  const clean = plainText(p);
  return clean.length <= 40 && /[$₹£€]\s?\d|\d\s?(usd|inr|rs)\b/i.test(clean) ? clean : null;
}

function fmtDate(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString([], { month: "short", day: "numeric", year: "numeric" });
}

/** Buyer questions shown before "Show all" */
const QUESTIONS_SHOWN = 5;

/** The picked tab or chip slides to its new place; the list under it swaps with a short fade and lift. */
const SLIDE = { type: "spring", stiffness: 500, damping: 40 } as const;
const SWAP = {
  initial: { opacity: 0, y: 8 },
  animate: { opacity: 1, y: 0, transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] } },
  exit: { opacity: 0, y: -4, transition: { duration: 0.12, ease: [0.55, 0.055, 0.675, 0.19] } },
} as const;

const googleSearch = (q: string) => `https://www.google.com/search?q=${encodeURIComponent(q)}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : /(s|sh|ch|x)$/.test(word) ? "es" : "s"}`;
const squash = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** What Google has on record for one checked competitor, in a few words. */
function onRecordLabel(c: SearchIntelView["adLibraryChecked"][number]): string {
  if (c.status === "api_error") return "Couldn't check";
  const max = c.adsOnRecord?.max ?? 0;
  if (max === 0) return "None on record";
  return c.adsOnRecord && c.adsOnRecord.min !== c.adsOnRecord.max ? `About ${max} ads` : plural(max, "ad");
}

function SectionLabel({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    // The hint drops under the heading when both don't fit, rather than squeezing the heading onto two lines
    <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5 mb-2">
      <h3 className="text-[14px] font-semibold text-ink">{children}</h3>
      {hint && <span className="text-[12px] text-muted shrink-0">{hint}</span>}
    </div>
  );
}

/**
 * A row of filter chips, each as wide as its words; the row wraps instead of running past the panel.
 * Unpicked chips are plain text; the picked one sits on a pill (`pill`: a shade one step off the surface
 * the row is on) that slides to it. The pills start on the cards' left edge, not outside it.
 */
function ChipRow<T extends string>({
  items,
  value,
  onChange,
  label,
  layoutId,
  pill,
}: {
  items: { id: T; label: string; count: number }[];
  value: T;
  onChange: (id: T) => void;
  label: string;
  layoutId: string;
  pill: string;
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap gap-x-0.5 gap-y-1">
      {items.map((it) => {
        const on = it.id === value;
        return (
          <button
            key={it.id}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(it.id)}
            className={`relative h-7 px-2.5 inline-flex items-center gap-1.5 rounded-full text-[13px] font-medium whitespace-nowrap cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ink active:scale-[0.97] transition-[color,transform] duration-200 ${
              on ? "text-ink" : "text-muted hover:text-ink"
            }`}
          >
            {on && <motion.span layoutId={layoutId} transition={SLIDE} className={`absolute inset-0 rounded-full ${pill}`} aria-hidden="true" />}
            <span className="relative">{it.label}</span>
            <span className="relative text-[12px] tabular-nums text-muted">{it.count}</span>
          </button>
        );
      })}
    </div>
  );
}

function Empty({ children }: { children: React.ReactNode }) {
  return (
    <p className="px-3 py-4 rounded-lg bg-field text-center text-[13px] text-soft leading-relaxed">
      {children}
    </p>
  );
}

/** Research status in plain words, with the real collection date. */
function statusOf(intel: SearchIntelView): { dot: string; label: string } {
  const date = fmtDate(intel.dataCollectedAt || intel.completedAt);
  if (intel.status === "unavailable") return { dot: "var(--c-danger)", label: "Research unavailable" };
  if (intel.status === "empty") return { dot: "var(--c-muted)", label: "No relevant results found" };
  if (intel.status === "legacy") return { dot: "var(--c-muted)", label: date ? `Older analysis · ${date}` : "Older analysis" };
  if (intel.status === "partial") return { dot: "var(--c-muted)", label: date ? `Partial results · ${date}` : "Partial results" };
  if (intel.cachedSearches > 0 && intel.cachedSearches === intel.totalSearches) {
    return { dot: "var(--c-muted)", label: date ? `Saved results from ${date}` : "Saved results" };
  }
  return { dot: "var(--c-violet)", label: date ? `From Google · ${date}` : "From Google" };
}

/** What signed-out visitors see instead of the search intel: what was found, in words, and a way to log in. */
function LockedIntel({ companyName, counts, onUnlock }: { companyName: string; counts: SearchIntelCounts; onUnlock?: () => void }) {
  const found = [
    counts.questions > 0 && `${plural(counts.questions, "question")} buyers ask Google`,
    counts.ads > 0 && `${plural(counts.ads, "competitor ad")} in this market`,
    counts.competitors > 0 && plural(counts.competitors, "competitor"),
  ].filter(Boolean) as string[];
  const summary =
    found.length > 0
      ? `Loopy found ${found.length > 1 ? `${found.slice(0, -1).join(", ")} and ${found[found.length - 1]}` : found[0]} for ${companyName}.`
      : `See what ${possessive(companyName)} buyers search on Google and who's competing for them.`;

  return (
    <div className="flex-1 px-4 pb-5 pt-1">
      <div className="rounded-[10px] bg-field px-4 py-5">
        <h3 className="flex items-center gap-2 text-[14px] font-semibold text-ink">
          <Lock className="w-4 h-4 text-soft shrink-0" aria-hidden="true" />
          Log in to see the search intel
        </h3>
        <p className="mt-2 text-[13px] text-soft leading-relaxed">{summary}</p>
        <button
          type="button"
          onClick={onUnlock}
          className="mt-4 inline-flex items-center h-9 px-4 rounded-full bg-ink text-page text-[13px] font-semibold hover:bg-strong active:scale-[0.98] transition cursor-pointer"
        >
          Log in
        </button>
      </div>
    </div>
  );
}

/** One search ad as buyers saw it, with every search it showed up on. */
function SearchAdCard({ ad }: { ad: KeywordAdResult }) {
  const domain = ad.advertiserDomain || domainOf(ad.displayedLink) || domainOf(ad.link);
  const queries = (ad.observations?.length ? ad.observations.map((o) => o.query) : [ad.query]).filter(Boolean);
  return (
    <a
      href={ad.link || undefined}
      target="_blank"
      rel="noopener noreferrer"
      className="block p-3 rounded-lg bg-field hover:bg-hover transition-colors group"
    >
      <div className="flex items-center gap-1.5 text-[12px] text-soft min-w-0">
        <span className="font-semibold text-body shrink-0">Sponsored</span>
        <span>·</span>
        <span className="truncate">{domain}</span>
        {ad.competitorName && (
          <span className="ml-auto shrink-0 px-1.5 py-0.5 rounded bg-line text-[12px] text-body">{ad.competitorName}</span>
        )}
      </div>
      <h4 className="text-[14px] font-medium text-sky leading-snug mt-1 group-hover:underline">{ad.title}</h4>
      {ad.snippet && <p className="text-[12px] text-soft leading-relaxed mt-1 line-clamp-3">{ad.snippet}</p>}
      {queries.length > 0 && (
        <p className="text-[12px] text-muted mt-2 line-clamp-2">
          Seen on {queries.map((q) => `“${q}”`).join(", ")}
          {ad.collectedAt && ` · ${fmtDate(ad.collectedAt)}`}
        </p>
      )}
    </a>
  );
}

export function IntelligenceSidebar({
  intel,
  companyName,
  sessionId,
  onAsk,
  isAsking = false,
  onUnlock,
  hiddenBelowLg = false,
  variant = "column",
}: IntelligenceSidebarProps) {
  const inTab = variant === "tab";
  const [tab, setTab] = useState<Tab>("questions");
  const listRef = useRef<HTMLDivElement>(null);
  const [openQuestion, setOpenQuestion] = useState<string | null>(null);
  const [answers, setAnswers] = useState<Record<string, QuickAnswer>>({});
  // Only the ad lists that have ads in them get a chip, competitors' first. With none at all, the Ads tab
  // isn't shown (the founder's call, 2026-12-23: a "0 Ads" tile and empty lists read as broken).
  const adGroups = (
    [
      { id: "competitor", label: "Competitors", count: intel.ads.competitor.length },
      { id: "library", label: "Ad Library", count: intel.adLibrary.length },
      { id: "other", label: "Other advertisers", count: intel.ads.other.length },
      { id: "own", label: "Your ads", count: intel.ads.own.length },
    ] satisfies { id: AdGroup; label: string; count: number }[]
  ).filter((g) => g.count > 0);
  const [adGroup, setAdGroup] = useState<AdGroup>(adGroups[0]?.id ?? "competitor");
  const pickedGroup = adGroups.find((g) => g.id === adGroup) ?? adGroups[0];
  const [filter, setFilter] = useState<"all" | CompetitorCategory>("all");
  const [openScore, setOpenScore] = useState<string | null>(null);
  const [showNotes, setShowNotes] = useState(false);
  // Less at once: five buyer questions, and the extra Google lists folded until asked for
  const [showAllQuestions, setShowAllQuestions] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);

  const { questions, competitors, adLibrary, counts } = intel;
  const status = statusOf(intel);

  const countFor = (f: "all" | CompetitorCategory) =>
    f === "all"
      ? competitors.length
      : f === "marketplace"
        ? competitors.filter((c) => c.category === "marketplace" || c.category === "publisher").length
        : competitors.filter((c) => c.category === f).length;

  const filteredCompetitors = competitors.filter((c) =>
    filter === "all" ? true : filter === "marketplace" ? c.category === "marketplace" || c.category === "publisher" : c.category === filter
  );

  // ─── AI answers for questions Google didn't answer (fetched once, then saved with the analysis) ───
  const fetchAnswer = async (id: string, question: string) => {
    setAnswers((a) => ({ ...a, [id]: { state: "loading" } }));
    try {
      const res = await fetch("/api/intelligence/quick-answer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, question }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Couldn't get an answer right now.");
      setAnswers((a) => ({ ...a, [id]: { state: "done", answer: data.answer, tip: data.tip } }));
    } catch (e) {
      setAnswers((a) => ({ ...a, [id]: { state: "error", message: e instanceof Error ? e.message : "Couldn't get an answer right now." } }));
    }
  };

  const toggleQuestion = (q: SearchIntelView["questions"][number]) => {
    if (openQuestion === q.id) {
      setOpenQuestion(null);
      return;
    }
    setOpenQuestion(q.id);
    const existing = answers[q.id];
    if (!q.googleAnswer && !q.aiAnswer && (!existing || existing.state === "error")) fetchAnswer(q.id, q.question);
  };

  const renderQuestion = (q: SearchIntelView["questions"][number]) => {
    const open = openQuestion === q.id;
    const fetched = answers[q.id];
    const ai = q.aiAnswer ?? (fetched?.state === "done" ? { text: fetched.answer, tip: fetched.tip } : undefined);
    return (
      <div
        key={q.id}
        className={`rounded-lg border transition-colors ${
          open ? "bg-hover border-transparent" : "bg-field border-transparent hover:bg-hover"
        }`}
      >
        <button
          onClick={() => toggleQuestion(q)}
          aria-expanded={open}
          className="w-full px-3 py-2.5 flex items-start justify-between gap-2 text-left cursor-pointer"
        >
          <span className="text-[13px] font-medium text-ink leading-snug">{q.question}</span>
          <ChevronDown className={`w-4 h-4 text-muted shrink-0 mt-0.5 transition-transform ${open ? "rotate-180" : ""}`} />
        </button>

        <AnimatePresence initial={false}>
          {open && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="px-3 pb-3 space-y-2.5">
                {q.googleAnswer && (
                  <div>
                    <p className="text-[12px] font-medium text-muted mb-1">From Google</p>
                    <p className="text-[13px] text-body leading-relaxed whitespace-pre-line">{q.googleAnswer.text}</p>
                  </div>
                )}

                {!q.googleAnswer && !ai && (!fetched || fetched.state === "loading") && (
                  <p className="flex items-start gap-2 py-1 text-[13px] text-soft leading-relaxed" role="status">
                    <span className="mt-[3px] w-3.5 h-3.5 border-2 border-soft border-t-transparent rounded-full animate-spin shrink-0" aria-hidden="true" />
                    Google showed no answer, so Loopy is writing one. This can take up to 20 seconds.
                  </p>
                )}

                {fetched?.state === "error" && !ai && (
                  <div className="flex items-center justify-between gap-2 text-[12px] text-soft">
                    <span>{fetched.message}</span>
                    <button
                      onClick={() => fetchAnswer(q.id, q.question)}
                      className="inline-flex items-center gap-1 text-ink hover:underline cursor-pointer shrink-0"
                    >
                      <RotateCcw className="w-3 h-3" />
                      Retry
                    </button>
                  </div>
                )}

                {ai && (
                  <div>
                    <p className="text-[12px] font-medium text-muted mb-1">Loopy&apos;s answer</p>
                    {!q.googleAnswer && <p className="text-[13px] text-body leading-relaxed whitespace-pre-line">{ai.text}</p>}
                    {ai.tip && (
                      <p className="mt-1.5 text-[12px] text-ink leading-relaxed pl-2.5 border-l-2 border-line-hover">
                        <span className="text-ink font-semibold">Use it: </span>
                        {ai.tip}
                      </p>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pt-0.5 text-[12px]">
                  {onAsk && (
                    <button
                      onClick={() =>
                        onAsk(
                          `Buyers ask Google: "${q.question}". How should ${companyName} answer this in our content and on our website? Give me a ready-to-post answer and a short video idea.`,
                          "content"
                        )
                      }
                      disabled={isAsking}
                      className="inline-flex items-center gap-1.5 text-ink font-medium hover:underline disabled:opacity-40 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Turn into content
                    </button>
                  )}
                  <a
                    href={q.googleAnswer?.sourceUrl || googleSearch(q.question)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-soft hover:text-ink"
                  >
                    {q.googleAnswer?.sourceUrl ? q.googleAnswer.sourceTitle || domainOf(q.googleAnswer.sourceUrl) : "See on Google"}
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
                {q.sourceQuery && <p className="text-[12px] text-muted">Google showed this for “{q.sourceQuery}”</p>}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    );
  };

  // The Ads number is every ad behind the tab. Signed out, the lists aren't sent, so it's the count the
  // server gives (competitors' ads), and the tab still goes when that's zero.
  const adsTotal = intel.locked ? counts.ads : adGroups.reduce((n, g) => n + g.count, 0);
  const tabs: { id: Tab; count: number; label: string }[] = [
    { id: "questions", count: counts.questions, label: "Questions" },
    ...(adsTotal > 0 ? [{ id: "ads" as const, count: adsTotal, label: "Ads" }] : []),
    { id: "competitors", count: counts.competitors, label: "Competitors" },
  ];
  const searchAds: Record<Exclude<AdGroup, "library">, KeywordAdResult[]> = intel.ads;

  // Competitor filters: only kinds that have someone in them, and no row at all when "All" is the only real choice
  const filters = (
    [
      { id: "all", label: "All", count: countFor("all") },
      { id: "direct", label: "Direct", count: countFor("direct") },
      { id: "indirect", label: "Indirect", count: countFor("indirect") },
      { id: "marketplace", label: "Marketplaces", count: countFor("marketplace") },
    ] satisfies { id: "all" | CompetitorCategory; label: string; count: number }[]
  ).filter((f) => f.id === "all" || f.count > 0);

  // The picked tab or chip: one shade off the surface it sits on. Beside the strategy that's the grey
  // panel, so the panel's dark tile colour; on the Research tab's surface the tile colour is too faint.
  const pill = inTab ? "bg-hover-strong" : "bg-field";

  return (
    <MotionConfig reducedMotion="user">
    <aside
      className={
        inTab
          ? // The Research tab: the title and the three counts on the left, the list beside them at a readable width
            "w-full flex flex-col lg:grid lg:grid-cols-[272px_minmax(0,1fr)] rounded-[12px] bg-surface overflow-hidden [overflow-wrap:anywhere]"
          : // Beside the strategy: it stays in view between the tabs and the question bar, and scrolls inside.
            // A grey panel (globals.css, .ll-intel), so the research reads apart from the coloured strategy.
            `w-full lg:w-84 xl:w-96 shrink-0 flex-col rounded-[12px] bg-intel ll-intel overflow-hidden [overflow-wrap:anywhere] lg:sticky lg:top-[124px] lg:max-h-[calc(100dvh-240px)] ${
              hiddenBelowLg ? "hidden lg:flex" : "flex"
            }`
      }
    >
      {/* Header */}
      <div className={inTab ? "px-5 sm:px-6 pt-5 pb-3 lg:pb-6 lg:border-r lg:border-edge" : "px-4 pt-4 pb-3"}>
        <div className={inTab ? "flex flex-wrap items-center justify-between gap-2 lg:flex-col lg:items-start lg:gap-1" : "flex items-center justify-between gap-2"}>
          <h2 className={`font-semibold text-ink ${inTab ? "text-[16px]" : "text-[15px]"}`}>Search intel</h2>
          <span className="flex items-center gap-1.5 text-[12px] text-soft min-w-0">
            <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: status.dot }} />
            <span className="truncate">{status.label}</span>
          </span>
        </div>
        <p className={`text-soft leading-snug ${inTab ? "text-[14px] mt-1 lg:mt-3" : "text-[13px] mt-0.5"}`}>
          What {possessive(companyName)} buyers search, and who&apos;s competing for them
          {intel.market ? ` on Google ${intel.market.searchLocation.split(",")[0]}` : ""}.
        </p>

        {/* Tabs as figures: each number is the length of the list behind it, always in full ink. The picked one
            sits on a tile that slides to it; the others are plain text. The tiles start on the cards' left edge. */}
        <div
          className={`mt-3 grid gap-1 ${tabs.length === 2 ? "grid-cols-2" : "grid-cols-3"} ${inTab ? "max-w-xl lg:grid-cols-1 lg:mt-5" : ""}`}
          role="tablist"
          aria-label="Search intel"
        >
          {tabs.map((t) => {
            const active = !intel.locked && tab === t.id;
            return (
              <button
                key={t.id}
                role="tab"
                aria-selected={active}
                onClick={() => {
                  if (intel.locked) return onUnlock?.();
                  setTab(t.id);
                  listRef.current?.scrollTo({ top: 0 });
                }}
                className={`group relative rounded-lg px-2 py-2 text-left cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-ink active:scale-[0.97] transition-transform duration-200 ${
                  inTab ? "lg:flex lg:items-baseline lg:gap-3 lg:py-2.5" : ""
                }`}
              >
                {active && <motion.span layoutId="intel-tab" transition={SLIDE} className={`absolute inset-0 rounded-lg ${pill}`} aria-hidden="true" />}
                <span className={`relative block text-[18px] font-semibold leading-none tabular-nums text-ink ${inTab ? "lg:w-8 lg:text-[20px]" : ""}`}>
                  <Counter value={t.count} fontSize="1em" fade={0} />
                </span>
                <span
                  className={`relative block mt-1.5 text-[12px] leading-none transition-colors duration-200 ${
                    active ? "text-ink" : "text-muted group-hover:text-soft"
                  } ${inTab ? "lg:mt-0 lg:text-[14px] lg:font-medium" : ""}`}
                >
                  {t.label}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {intel.locked ? (
        <LockedIntel companyName={companyName} counts={counts} onUnlock={onUnlock} />
      ) : (
        <div ref={listRef} className={inTab ? "relative flex-1 min-w-0 px-5 sm:px-6 pb-6 pt-1 lg:pt-6" : "relative flex-1 lg:overflow-y-auto px-4 pb-4 pt-1 custom-scrollbar"}>
          {/* popLayout: the old list steps out of the flow and fades while the new one arrives, so nothing waits on it */}
          <AnimatePresence mode="popLayout" initial={false}>
          <motion.div key={tab} {...SWAP} className={`relative space-y-6 ${inTab ? "max-w-[760px]" : ""}`}>
          {/* ═══ QUESTIONS ═══ */}
          {tab === "questions" && (
            <>
              <section>
                <SectionLabel hint="From Google's “People also ask”">What buyers ask Google</SectionLabel>
                {questions.length === 0 ? (
                  <Empty>Google didn&apos;t show buyer questions for these searches.</Empty>
                ) : (
                  <div className="space-y-1.5">
                    {questions.slice(0, QUESTIONS_SHOWN).map(renderQuestion)}
                    {/* The rest unfold under the first five */}
                    <AnimatePresence initial={false}>
                      {showAllQuestions && questions.length > QUESTIONS_SHOWN && (
                        <motion.div
                          key="more-questions"
                          initial={{ height: 0, opacity: 0 }}
                          animate={{ height: "auto", opacity: 1 }}
                          exit={{ height: 0, opacity: 0 }}
                          transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                          className="overflow-hidden"
                        >
                          <div className="space-y-1.5">{questions.slice(QUESTIONS_SHOWN).map(renderQuestion)}</div>
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </div>
                )}
                {questions.length > QUESTIONS_SHOWN && (
                  <button
                    type="button"
                    onClick={() => setShowAllQuestions((v) => !v)}
                    aria-expanded={showAllQuestions}
                    className="mt-2.5 inline-flex items-center gap-1 text-[12px] text-soft hover:text-ink cursor-pointer"
                  >
                    {showAllQuestions ? "Show fewer" : `Show all ${questions.length}`}
                    <ChevronDown className={`w-3.5 h-3.5 transition-transform duration-200 ${showAllQuestions ? "rotate-180" : ""}`} aria-hidden="true" />
                  </button>
                )}
              </section>

              {(intel.searches.length > 0 || intel.organic.length > 0 || intel.shopping.length > 0) && (
                <section>
                  <button
                    type="button"
                    onClick={() => setMoreOpen((v) => !v)}
                    aria-expanded={moreOpen}
                    className="w-full flex items-baseline justify-between gap-2 text-left cursor-pointer group"
                  >
                    <span className="inline-flex items-center gap-1 text-[14px] font-semibold text-ink">
                      More from Google
                      <ChevronDown className={`w-4 h-4 text-muted transition-transform duration-200 ${moreOpen ? "rotate-180" : ""}`} aria-hidden="true" />
                    </span>
                    <span className="text-[12px] text-muted shrink-0 group-hover:text-soft transition-colors">
                      {[
                        intel.searches.length ? `${intel.searches.length} searches` : "",
                        intel.organic.length ? `${intel.organic.length} sites` : "",
                        intel.shopping.length ? `${intel.shopping.length} products` : "",
                      ]
                        .filter(Boolean)
                        .join(", ")}
                    </span>
                  </button>
                  <AnimatePresence initial={false}>
                    {moreOpen && (
                      <motion.div
                        initial={{ height: 0, opacity: 0 }}
                        animate={{ height: "auto", opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }}
                        transition={{ duration: 0.26, ease: [0.22, 1, 0.36, 1] }}
                        className="overflow-hidden"
                      >
                        <div className="pt-4 space-y-6">
                      {intel.searches.length > 0 && (
                        <section>
                          <SectionLabel hint={intel.cachedSearches ? `${intel.cachedSearches} reused from earlier` : undefined}>What we searched</SectionLabel>
                          <div className="space-y-1">
                            {intel.searches.map((s, idx) => (
                              <a
                                key={idx}
                                href={s.purpose === "ad_library" ? `https://adstransparency.google.com/?domain=${encodeURIComponent(s.query)}` : googleSearch(s.query)}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg bg-field hover:bg-hover transition-colors group"
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <Search className="w-3.5 h-3.5 text-muted shrink-0" />
                                  <span className="text-[13px] text-body truncate group-hover:text-ink">{s.query}</span>
                                </span>
                                <span className={`text-[12px] shrink-0 ${s.ok ? "text-muted" : "text-danger"}`}>
                                  {s.ok ? PURPOSE_LABEL[s.purpose] || s.purpose : "Failed"}
                                </span>
                              </a>
                            ))}
                          </div>
                        </section>
                      )}

                      {intel.organic.length > 0 && (
                        <section>
                          <SectionLabel hint="Unpaid results">Who ranks on Google</SectionLabel>
                          <ol className="space-y-1">
                            {intel.organic.map((o, idx) => (
                              <li key={idx}>
                                <a href={o.link} target="_blank" rel="noopener noreferrer" className="flex gap-2.5 px-3 py-2 rounded-lg hover:bg-field transition-colors group">
                                  <span className="text-[12px] font-semibold text-muted tabular-nums w-4 shrink-0 pt-px">{o.position}</span>
                                  <span className="min-w-0">
                                    <span className="block text-[13px] text-ink leading-snug line-clamp-2 group-hover:underline">{o.title}</span>
                                    <span className="block text-[12px] text-muted truncate mt-0.5">{o.domain}</span>
                                  </span>
                                </a>
                              </li>
                            ))}
                          </ol>
                        </section>
                      )}

                      {intel.shopping.length > 0 && (
                        <section>
                          <SectionLabel hint="Google Shopping">Products shown to buyers</SectionLabel>
                          <div className="space-y-1">
                            {intel.shopping.map((p, idx) => (
                              <a
                                key={idx}
                                href={p.link}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="flex items-center gap-3 px-3 py-2 rounded-lg bg-field hover:bg-hover transition-colors"
                              >
                                {p.thumbnail && (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img loading="lazy" src={p.thumbnail} alt="" width={36} height={36} className="w-9 h-9 rounded-md object-cover bg-line shrink-0" />
                                )}
                                <span className="min-w-0 flex-1">
                                  <span className="block text-[12px] text-ink truncate">{p.title}</span>
                                  {p.source && <span className="block text-[12px] text-muted truncate">{p.source}</span>}
                                </span>
                                {p.price && <span className="text-[13px] font-semibold text-ink shrink-0">{p.price}</span>}
                              </a>
                            ))}
                          </div>
                        </section>
                      )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </section>
              )}
            </>
          )}

          {/* ═══ ADS ═══ (only when there are some: see adGroups) */}
          {tab === "ads" && pickedGroup && (
            <>
              {adGroups.length > 1 && (
                <ChipRow items={adGroups} value={pickedGroup.id} onChange={setAdGroup} label="Which ads" layoutId="intel-ad-group" pill={pill} />
              )}

              <AnimatePresence mode="popLayout" initial={false}>
              {pickedGroup.id !== "library" ? (
                <motion.section key={pickedGroup.id} {...SWAP} className="space-y-2">
                  {pickedGroup.id === "other" && (
                    <p className="text-[12px] text-muted leading-relaxed">
                      Advertisers on your buyers&apos; searches that we couldn&apos;t confirm as competitors.
                    </p>
                  )}
                  {searchAds[pickedGroup.id].map((ad) => (
                    <SearchAdCard key={ad.id} ad={ad} />
                  ))}
                  <p className="pt-1 text-[12px] text-muted leading-relaxed">
                    Sponsored results we saw while searching. Seeing an ad shows it ran for that search, not its budget or results.
                  </p>
                </motion.section>
              ) : (
                <motion.section key="library" {...SWAP}>
                  <SectionLabel hint="Google Ads Transparency Center">Competitors&apos; ads on record</SectionLabel>
                  <p className="text-[12px] text-muted leading-relaxed -mt-1 mb-2.5">
                    Recent ads Google has on record for each competitor, for any product, not only this category.
                  </p>
                  {/* Who was checked, and how many ads each has on record: the list below shows a few of them */}
                  {(intel.adLibraryChecked ?? []).length > 0 && (
                    <ul className="mb-3 rounded-lg bg-field divide-y divide-edge" aria-label="Competitors checked">
                      {intel.adLibraryChecked.map((c) => {
                        const has = (c.adsOnRecord?.max ?? 0) > 0;
                        return (
                          <li key={c.domain || c.name} className="flex items-start justify-between gap-3 px-3 py-2">
                            <span className="min-w-0">
                              <span className="block text-[13px] font-medium text-ink truncate">{c.name}</span>
                              {c.accounts.length > 0 && (
                                <span className="block text-[12px] text-muted truncate">Ad account: {c.accounts.join(", ")}</span>
                              )}
                            </span>
                            <span className={`shrink-0 text-[13px] tabular-nums ${has ? "font-medium text-ink" : "text-muted"}`}>{onRecordLabel(c)}</span>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  <div className="space-y-2.5">
                      {adLibrary.map((entry) => (
                        <div key={entry.id} className="rounded-lg bg-field p-3 space-y-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="text-[13px] font-semibold text-ink truncate">{entry.competitorName}</p>
                              {entry.advertiser && (entry.advertiserMatchesCompetitor === false || squash(entry.advertiser) !== squash(entry.competitorName)) && (
                                <p className="text-[12px] text-muted truncate">
                                  {entry.advertiserMatchesCompetitor === false ? "Run by" : "Ad account:"} {entry.advertiser}
                                </p>
                              )}
                            </div>
                            <span className="shrink-0 px-1.5 py-0.5 rounded bg-line text-[12px] text-body capitalize">{entry.format} ad</span>
                          </div>

                          {entry.previewImageUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={entry.previewImageUrl}
                              alt={`${entry.competitorName} ${entry.format} ad preview`}
                              loading="lazy"
                              className="w-full max-h-48 rounded-lg border border-line object-contain bg-white"
                            />
                          ) : (
                            <div className="flex items-center gap-2 px-3 py-3 rounded-lg border border-dashed border-line text-[12px] text-muted">
                              <ImageOff className="w-4 h-4 shrink-0" />
                              Google didn&apos;t provide a preview for this {entry.format} ad.
                            </div>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[12px] text-soft">
                            <span>
                              {entry.firstShownAt && entry.lastShownAt
                                ? `Shown ${fmtDate(entry.firstShownAt)} to ${fmtDate(entry.lastShownAt)}`
                                : entry.lastShownAt
                                  ? `Last shown ${fmtDate(entry.lastShownAt)}`
                                  : "Dates not provided"}
                              {typeof entry.totalDaysShown === "number" && ` · ${plural(entry.totalDaysShown, "day")}`}
                            </span>
                            {entry.detailsUrl && (
                              <a
                                href={entry.detailsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-body hover:text-ink"
                              >
                                View on Google
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        </div>
                      ))}
                  </div>
                </motion.section>
              )}
              </AnimatePresence>
            </>
          )}

          {/* ═══ COMPETITORS ═══ */}
          {tab === "competitors" && (
            <>
              {filters.length > 2 && (
                <ChipRow items={filters} value={filter} onChange={setFilter} label="Kind of competitor" layoutId="intel-filter" pill={pill} />
              )}

              <AnimatePresence mode="wait" initial={false}>
              <motion.div key={filter} {...SWAP}>
              {filteredCompetitors.length === 0 ? (
                <Empty>{competitors.length === 0 ? "No competitors were confirmed by the search results." : "No competitors in this group."}</Empty>
              ) : (
                <div className="space-y-2">
                  {filteredCompetitors.map((comp) => {
                    const key = comp.domain || comp.name;
                    const detailsOpen = openScore === key;
                    const runsAds = (comp.sponsoredRankings && comp.sponsoredRankings.length > 0) || comp.transparencyStatus === "verified_has_ads";
                    const site = comp.website || comp.domain;
                    const factors = comp.scoreFactors;
                    const legacy = comp.scoreBreakdown;
                    return (
                      <div key={key} className="rounded-lg bg-field p-3 space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <h4 className="text-[14px] font-semibold text-ink truncate">{comp.name}</h4>
                            <div className="flex items-center gap-1.5 text-[12px] text-muted mt-0.5 min-w-0">
                              <span className="shrink-0">{CATEGORY_LABEL[comp.category || ""] || "Competitor"}</span>
                              {site && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <a
                                    href={site.startsWith("http") ? site : `https://${site}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="hover:text-ink inline-flex items-center gap-0.5 min-w-0"
                                  >
                                    <span className="truncate">{domainOf(site)}</span>
                                    <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                                  </a>
                                </>
                              )}
                            </div>
                            {/* On its own line: tacked onto the line above, it wrapped and left a "·" hanging */}
                            {runsAds && <p className="text-[12px] text-body mt-0.5">Runs Google ads</p>}
                          </div>
                          <button
                            onClick={() => setOpenScore(detailsOpen ? null : key)}
                            aria-expanded={detailsOpen}
                            title="How this was worked out"
                            className="shrink-0 text-right cursor-pointer group"
                          >
                            {typeof comp.score === "number" ? (
                              <span className="block text-[15px] font-semibold text-ink tabular-nums leading-none">
                                {comp.score}
                                <span className="text-[12px] text-muted font-normal">/100</span>
                              </span>
                            ) : (
                              <span className="block text-[12px] text-muted leading-none">Not scored</span>
                            )}
                            <span className="block text-[12px] text-muted mt-1 group-hover:text-soft">
                              {typeof comp.score === "number" ? "match · why?" : "why?"}
                            </span>
                          </button>
                        </div>

                        {typeof comp.score === "number" && (
                          <div className="h-1 rounded-full bg-line overflow-hidden" aria-hidden="true">
                            <div className="h-full rounded-full bg-violet" style={{ width: `${Math.min(100, comp.score)}%` }} />
                          </div>
                        )}

                        <AnimatePresence initial={false}>
                        {detailsOpen && (
                          <motion.div
                            key="details"
                            initial={{ height: 0, opacity: 0 }}
                            animate={{ height: "auto", opacity: 1 }}
                            exit={{ height: 0, opacity: 0 }}
                            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
                            className="overflow-hidden"
                          >
                          <div className="space-y-2 pt-1 text-[12px] text-soft">
                            {factors?.map((f) => (
                              <div key={f.key} className="flex justify-between gap-3">
                                <span>
                                  {f.label} <span className="text-muted">· {f.basis}</span>
                                </span>
                                <span className="text-ink tabular-nums shrink-0">
                                  {f.points}/{f.max}
                                </span>
                              </div>
                            ))}
                            {!factors && legacy && (
                              <p className="text-muted">Older analysis: this score used fixed estimates. Run a new analysis for an evidence-based score.</p>
                            )}
                            {typeof comp.score !== "number" && <p className="text-muted">Not enough evidence for a match score.</p>}
                            {comp.evidence && comp.evidence.length > 0 && (
                              <div>
                                <p className="text-muted mb-1">Confirmed by:</p>
                                <ul className="space-y-1">
                                  {comp.evidence.map((e, i) => (
                                    <li key={i} className="truncate">
                                      {e.url ? (
                                        <a href={e.url} target="_blank" rel="noopener noreferrer" className="hover:text-ink hover:underline">
                                          {e.title}
                                        </a>
                                      ) : (
                                        e.title
                                      )}
                                      {e.query && <span className="text-muted"> · “{e.query}”</span>}
                                    </li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                          </motion.div>
                        )}
                        </AnimatePresence>

                        {comp.description && <p className="text-[12px] text-soft leading-relaxed line-clamp-3">{plainText(comp.description)}</p>}

                        {realPrice(comp.pricing) && (
                          <p className="text-[12px] text-soft">
                            <span className="text-muted">Price seen in results: </span>
                            <span className="text-ink">{realPrice(comp.pricing)}</span>
                          </p>
                        )}

                        {onAsk && (
                          <button
                            onClick={() =>
                              onAsk(`How can ${companyName} win customers from ${comp.name}${comp.domain ? ` (${comp.domain})` : ""}? Give me 3 specific moves for this week.`, "strategy")
                            }
                            disabled={isAsking}
                            className="inline-flex items-center gap-1.5 text-[12px] font-medium text-ink hover:underline disabled:opacity-40 cursor-pointer"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            How do I beat them?
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
              </motion.div>
              </AnimatePresence>

              <p className="text-[12px] text-muted leading-relaxed">
                Only companies the search results confirm are listed. The match score adds product similarity (Loopy&apos;s read of the
                results), how many of the same searches they appear on, and whether they advertise there. It isn&apos;t a probability
                and doesn&apos;t measure size, revenue, price or location.
              </p>
            </>
          )}
          </motion.div>
          </AnimatePresence>
        </div>
      )}

      <div className={`px-4 py-2.5 border-t border-hair text-[12px] text-muted ${inTab ? "lg:col-span-2 lg:px-6" : ""}`}>
        <div className="flex items-center justify-between gap-2">
          <span>From Google search results and the web</span>
          {!intel.locked && intel.limitations.length > 0 && (
            <button onClick={() => setShowNotes((s) => !s)} className="shrink-0 text-soft hover:text-ink cursor-pointer">
              {showNotes ? "Hide notes" : `Notes (${intel.limitations.length})`}
            </button>
          )}
        </div>
        {showNotes && !intel.locked && (
          <ul className="mt-2 space-y-1 text-[12px] text-soft leading-relaxed list-disc pl-4">
            {intel.limitations.map((l, i) => (
              <li key={i}>{l}</li>
            ))}
          </ul>
        )}
      </div>
    </aside>
    </MotionConfig>
  );
}
