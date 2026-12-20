"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Copy, ExternalLink, Lightbulb, Minus, Play, RotateCcw, Sparkles, TrendingDown, TrendingUp, X } from "lucide-react";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { MiniTick } from "@/components/ui/MiniTick";
import { hourName, inBestWindow } from "@/lib/intelligence/content-preview";
import type { ContentIntel, ContentTool } from "@/lib/intelligence/types";
import { display } from "./workspace/display-font";
import { BAR, fade, LINE, MARK, TINT, TOOL, TOOLS } from "./workspace/plan-look";
import type { Origin } from "./workspace/ToolCards";

/**
 * The content tools for one analysis, in one window with a tab per tool: best time to post
 * (Google Trends), videos to learn from (YouTube), news to post about (Google News + Loopy) and
 * words people search (Trends related searches + autocomplete). Opened from the Content tab's
 * cards or the ☰ menu; it grows out of whatever opened it, in that tool's colour. Older analyses
 * collect the data the first time this opens (src/app/api/intelligence/content).
 */

const EASE_OUT = [0.22, 1, 0.36, 1] as const;
const SLIDE = { type: "spring", stiffness: 500, damping: 40 } as const;
/** Bars that aren't the best ones */
const REST = "var(--c-line-hover)";

const compact = (n: number) => new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(n);

function zoneLabel(timeZone: string): string {
  if (timeZone === "Asia/Kolkata") return "India time";
  try {
    return new Intl.DateTimeFormat("en", { timeZone, timeZoneName: "short" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}

function ago(iso?: string): string {
  if (!iso) return "";
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

const dateLabel = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });

/** A list item that rises in after the ones above it. */
function Rise({ i, children, className = "" }: { i: number; children: ReactNode; className?: string }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? false : { opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: 0.05 + i * 0.045, duration: 0.32, ease: EASE_OUT }}
    >
      {children}
    </motion.div>
  );
}

/** Copy text; the button shows the green tick for a moment. */
function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  const copy = useCallback(async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(key);
      window.setTimeout(() => setCopied((k) => (k === key ? null : k)), 1600);
    } catch {
      /* the clipboard was blocked: nothing to show */
    }
  }, []);
  return { copied, copy };
}

const SMALL_BUTTON =
  "group inline-flex items-center gap-1.5 h-9 px-3.5 rounded-full bg-hover hover:bg-hover-strong text-[14px] text-body hover:text-ink active:scale-[0.97] transition cursor-pointer";

function CopyButton({ id, text, label = "Copy", copied, onCopy }: { id: string; text: string; label?: string; copied: string | null; onCopy: (id: string, text: string) => void }) {
  const done = copied === id;
  return (
    <button type="button" onClick={() => onCopy(id, text)} className={SMALL_BUTTON} aria-label={done ? "Copied" : label}>
      {done ? <MiniTick size={14} /> : <Copy className="w-3.5 h-3.5 text-soft" aria-hidden="true" />}
      <span className={done ? "text-ok" : ""}>{done ? "Copied" : label}</span>
    </button>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="space-y-3">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[16px] font-semibold text-ink">{title}</h3>
        {hint && <span className="text-[13px] text-muted text-right">{hint}</span>}
      </div>
      {children}
    </section>
  );
}

function Empty({ children }: { children: ReactNode }) {
  return <p className="rounded-lg bg-raised px-4 py-3 text-[15px] leading-relaxed text-soft">{children}</p>;
}

// ─── Best time to post ───

function BestTime({ data }: { data: ContentIntel }) {
  const reduce = useReducedMotion();
  const t = data.bestTime;
  if (!t) return <Empty>Google Trends doesn&apos;t have enough searches for &ldquo;{data.term}&rdquo; to show a pattern yet.</Empty>;
  const where = data.country === "India" ? "in India" : `in ${data.country}`;
  const maxMonth = Math.max(...t.months.map((m) => m.value), 1);
  const Trend = t.trend === "rising" ? TrendingUp : t.trend === "falling" ? TrendingDown : Minus;
  const trendText =
    t.trend === "rising"
      ? "More people are searching than 3 months ago: a good time to post more."
      : t.trend === "falling"
        ? "Fewer people are searching than 3 months ago. Posts that answer a real question work best in quiet months."
        : "About as many people are searching as 3 months ago.";

  return (
    <div className="space-y-7">
      {t.bestWindow ? (
        <Rise i={0} className="rounded-[10px] bg-purple-tint p-5">
          <p className="text-[15px] font-semibold" style={{ color: MARK.purple }}>
            Best hours
          </p>
          <p className={`${display} mt-1 text-[28px] leading-tight font-semibold text-ink`}>
            {hourName(t.bestWindow.start)} to {hourName(t.bestWindow.end)}
            <span className="ml-2 text-[14px] font-medium text-soft">{zoneLabel(data.timeZone)}</span>
          </p>
          <p className="mt-2 text-[15px] leading-relaxed text-body text-pretty">
            When people {where} search for {data.term}, from the last 7 days. Post 30 to 60 minutes before {hourName(t.bestWindow.start)}, so your post is new
            when they look.
          </p>
          {t.bestDays && t.bestDays.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <span className="text-[14px] text-soft">Busiest days</span>
              {t.bestDays.map((d) => (
                <span key={d} className="rounded-full px-2.5 py-0.5 text-[14px] font-semibold"
                  style={{ background: fade(LINE.purple, 25), color: MARK.purple }}>
                  {d}
                </span>
              ))}
            </div>
          )}
          {t.hours && (
            <div className="mt-5" aria-label="Search interest by hour of the day">
              <div className="flex items-end gap-[3px] h-16">
                {t.hours.map((v, h) => (
                  <motion.span
                    key={h}
                    title={`${hourName(h)}: ${v}`}
                    className="flex-1 rounded-t-[3px]"
                    style={{ height: `${Math.max(4, v)}%`, background: inBestWindow(h, t.bestWindow) ? BAR : "var(--c-purple-rest)", transformOrigin: "bottom" }}
                    initial={reduce ? false : { scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ delay: 0.15 + h * 0.012, duration: 0.4, ease: EASE_OUT }}
                  />
                ))}
              </div>
              <div className="mt-1.5 flex justify-between text-[12px] text-soft">
                <span>12 AM</span>
                <span>6 AM</span>
                <span>12 PM</span>
                <span>6 PM</span>
                <span>11 PM</span>
              </div>
            </div>
          )}
        </Rise>
      ) : (
        <Empty>Too few searches in the last 7 days to tell the best hours. The months below still show the busy season.</Empty>
      )}

      <Rise i={1}>
        <Section title="Busiest months" hint="Last 12 months">
          <div className="flex items-end gap-1.5 h-32" aria-label="Search interest by month">
            {t.months.map((m, i) => {
              const peak = t.peakMonths.includes(m.label);
              return (
                <div key={m.key} className="flex-1 flex flex-col items-center gap-1.5 h-full">
                  {/* The bar's own room, so its height is a share of this and not of bar plus label */}
                  <span className="flex-1 min-h-0 w-full flex items-end">
                  <motion.span
                    title={`${m.label}: ${m.value}`}
                    className="w-full rounded-t-md"
                    style={{ height: `${Math.max(4, (m.value / maxMonth) * 100)}%`, background: peak ? BAR : REST, transformOrigin: "bottom" }}
                    initial={reduce ? false : { scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ delay: 0.25 + i * 0.04, duration: 0.45, ease: EASE_OUT }}
                  />
                  </span>
                  <span className={`text-[12px] ${peak ? "font-semibold" : "text-muted"}`} style={peak ? { color: MARK.purple } : undefined}>
                    {m.label}
                  </span>
                </div>
              );
            })}
          </div>
          <p className="text-[15px] leading-relaxed text-soft">
            Busiest in <span className="text-ink font-medium">{t.peakMonths.join(" and ")}</span>: plan launches and offers for those months.
          </p>
          <p className="flex items-start gap-2 text-[15px] leading-relaxed text-soft">
            <Trend className="w-4 h-4 mt-[4px] shrink-0" style={{ color: MARK.purple }} aria-hidden="true" />
            {trendText}
          </p>
        </Section>
      </Rise>

      <p className="text-[13px] text-muted">
        From Google Trends for &ldquo;{data.term}&rdquo; {where}, {dateLabel(data.collectedAt)}. This is when people search, not when your followers are online.
      </p>
    </div>
  );
}

// ─── Reference videos ───

function Videos({ data, onAsk, company }: { data: ContentIntel; onAsk: (prompt: string) => void; company: string }) {
  if (!data.videos.length) return <Empty>YouTube didn&apos;t return videos for &ldquo;{data.term}&rdquo; this time.</Empty>;
  return (
    <div className="space-y-4">
      <p className="text-[15px] leading-relaxed text-soft text-pretty">
        Videos about {data.term} that people are watching on YouTube right now. Look at the first 3 seconds and the title: that&apos;s what earned the views.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {data.videos.map((v, i) => (
          <Rise key={v.link} i={i} className="rounded-[10px] bg-raised overflow-hidden flex flex-col">
            <a href={v.link} target="_blank" rel="noopener noreferrer" className="group block relative aspect-video bg-red-tint overflow-hidden">
              {v.thumbnail && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={v.thumbnail} alt="" width={480} height={360} loading="lazy" className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-[1.03]" />
              )}
              <span className="absolute inset-0 flex items-center justify-center">
                <span className="w-11 h-11 rounded-full bg-black/60 flex items-center justify-center transition-transform duration-200 group-hover:scale-110">
                  <Play className="w-5 h-5 text-white fill-white ml-0.5" aria-hidden="true" />
                </span>
              </span>
              {v.length && <span className="absolute right-2 bottom-2 rounded-md bg-black/75 px-1.5 py-0.5 text-[12px] font-medium text-white tabular-nums">{v.length}</span>}
            </a>
            <div className="p-3.5 flex flex-col gap-2 flex-1">
              <a href={v.link} target="_blank" rel="noopener noreferrer" className="text-[15px] font-medium leading-snug text-ink hover:underline line-clamp-2">
                {v.title}
              </a>
              <p className="text-[13px] text-muted">
                {[v.channel, v.views !== undefined ? `${compact(v.views)} views` : "", v.published].filter(Boolean).join(" · ")}
              </p>
              <div className="mt-auto pt-1">
                <button
                  type="button"
                  className={SMALL_BUTTON}
                  onClick={() =>
                    onAsk(
                      `Write a reel script for ${company} inspired by this video that's getting views on YouTube: "${v.title}". Keep what makes it work (the hook, the pace), but make it about what we sell.`
                    )
                  }
                >
                  <Sparkles className="w-4 h-4" style={{ color: MARK.red }} aria-hidden="true" />
                  Make one like this
                </button>
              </div>
            </div>
          </Rise>
        ))}
      </div>
      <p className="text-[13px] text-muted">From a YouTube search for &ldquo;{data.term}&rdquo;, {dateLabel(data.collectedAt)}.</p>
    </div>
  );
}

// ─── News hooks ───

function News({ data, writing, onAsk, company, copied, onCopy }: { data: ContentIntel; writing: boolean; onAsk: (prompt: string) => void; company: string; copied: string | null; onCopy: (id: string, text: string) => void }) {
  if (!data.news.length) return <Empty>No news about &ldquo;{data.term}&rdquo; in the last 30 days.</Empty>;
  return (
    <div className="space-y-4">
      <p className="text-[15px] leading-relaxed text-soft text-pretty">
        What&apos;s in the news about {data.term} this month, and how {company} can post about it while people are still talking about it.
      </p>
      {writing && <StillWriting>Loopy is writing a post idea for each story</StillWriting>}
      <div className="space-y-3">
        {data.news.map((n, i) => (
          <Rise key={n.link} i={i} className="rounded-[10px] bg-raised p-4">
            <p className="text-[13px] text-muted">{[n.source, ago(n.publishedAt)].filter(Boolean).join(" · ")}</p>
            <a href={n.link} target="_blank" rel="noopener noreferrer" className="group mt-1 inline-flex items-start gap-1.5 text-[16px] font-semibold leading-snug text-ink hover:underline">
              {n.title}
              <ExternalLink className="w-3.5 h-3.5 mt-1 shrink-0 text-dim transition-transform duration-200 group-hover:translate-x-[2px] group-hover:-translate-y-[2px]" aria-hidden="true" />
            </a>
            {n.hook && (
              <motion.div
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.4 }}
                className="mt-3 rounded-[8px] px-4 py-3"
                style={{ background: TINT.blue }}
              >
                <p className="flex items-center gap-2 text-[14px] font-semibold" style={{ color: MARK.blue }}>
                  <Lightbulb className="w-4 h-4 shrink-0" aria-hidden="true" />
                  Post idea
                </p>
                <p className="mt-1 text-[15px] leading-relaxed text-ink text-pretty">{n.hook}</p>
              </motion.div>
            )}
            <div className="mt-3 flex flex-wrap gap-2">
              <button
                type="button"
                className={SMALL_BUTTON}
                onClick={() =>
                  onAsk(`Write an Instagram post for ${company} based on this news: "${n.title}"${n.source ? ` (${n.source})` : ""}.${n.hook ? ` The angle: ${n.hook}` : ""}`)
                }
              >
                <Sparkles className="w-4 h-4" style={{ color: MARK.blue }} aria-hidden="true" />
                Ask Loopy to write this post
              </button>
              {n.hook && <CopyButton id={`hook-${i}`} text={n.hook} label="Copy idea" copied={copied} onCopy={onCopy} />}
            </div>
          </Rise>
        ))}
      </div>
      <p className="text-[13px] text-muted">From Google News, {dateLabel(data.collectedAt)}. Post ideas are Loopy&apos;s.</p>
    </div>
  );
}

// ─── Caption keywords ───

function Keywords({ data, writing, copied, onCopy }: { data: ContentIntel; writing: boolean; copied: string | null; onCopy: (id: string, text: string) => void }) {
  if (!data.keywords.length && !data.captions.length) return <Empty>Google didn&apos;t return search phrases for &ldquo;{data.term}&rdquo; this time.</Empty>;
  const tags = data.hashtags.join(" ");
  return (
    <div className="space-y-7">
      {data.keywords.length > 0 && (
        <Rise i={0}>
          <Section title="What people search" hint="Tap one to copy it">
            <div className="flex flex-wrap gap-2">
              {data.keywords.map((k, i) => {
                const id = `kw-${i}`;
                const done = copied === id;
                return (
                  <motion.button
                    key={k.phrase}
                    type="button"
                    onClick={() => onCopy(id, k.phrase)}
                    className={`inline-flex items-center gap-1.5 min-h-9 px-3.5 py-1.5 rounded-full text-left text-[14px] transition-colors cursor-pointer ${
                      done ? "bg-ok/15 text-ok" : "bg-green-tint hover:bg-green-hover text-ink"
                    }`}
                    initial={{ opacity: 0, scale: 0.9 }}
                    animate={{ opacity: 1, scale: 1 }}
                    whileTap={{ scale: 0.95 }}
                    transition={{ delay: 0.08 + i * 0.03, type: "spring", duration: 0.35, bounce: 0.3 }}
                  >
                    {done && <MiniTick size={14} />}
                    {k.phrase}
                    {k.rising && !done && (
                      <span className="inline-flex items-center gap-1 text-[13px] font-semibold" style={{ color: MARK.green }}>
                        <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" />
                        {k.rising === "Breakout" ? "New" : k.rising}
                      </span>
                    )}
                  </motion.button>
                );
              })}
            </div>
            <p className="text-[13px] text-muted">From Google Trends related searches and Google autocomplete. The ones with an arrow are growing fast.</p>
          </Section>
        </Rise>
      )}

      {data.hashtags.length > 0 && (
        <Rise i={1}>
          <Section title="Hashtags">
            <div className="rounded-[8px] bg-raised px-4 py-3 text-[15px] leading-relaxed break-words" style={{ color: MARK.green }}>
              {tags}
            </div>
            <CopyButton id="hashtags" text={tags} label="Copy all as hashtags" copied={copied} onCopy={onCopy} />
          </Section>
        </Rise>
      )}

      {writing && !data.captions.length && <StillWriting>Loopy is writing example captions</StillWriting>}

      {data.captions.length > 0 && (
        <Rise i={2}>
          <Section title="Example captions" hint="Written by Loopy">
            <div className="space-y-3">
              {data.captions.map((c, i) => (
                <div key={i} className="rounded-[10px] bg-raised p-4">
                  <p className="text-[15px] leading-relaxed text-near whitespace-pre-line">{c}</p>
                  <div className="mt-3">
                    <CopyButton id={`cap-${i}`} text={c} copied={copied} onCopy={onCopy} />
                  </div>
                </div>
              ))}
            </div>
          </Section>
        </Rise>
      )}
    </div>
  );
}

// ─── The window ───

interface ContentToolsProps {
  /** The tool to show; null: closed */
  tool: ContentTool | null;
  onToolChange: (tool: ContentTool) => void;
  onClose: () => void;
  sessionId: string;
  companyName: string;
  /** Sends a question to Loopy (the window closes first) */
  onAsk: (prompt: string) => void;
  /** Where the thing that opened it is, so it grows out of there */
  origin?: Origin | null;
  /** Once the results are in: the Content tab's cards show a first look at them */
  onLoaded?: (content: ContentIntel) => void;
}

/** `writing`: the searches are done and Loopy is still writing the post ideas and captions */
type Load = { state: "idle" } | { state: "loading" } | { state: "error"; message: string } | { state: "done"; data: ContentIntel; writing: boolean };

/** While Loopy is still writing, how often the open window looks for the ideas. */
const LOOK_AGAIN_MS = 10_000;

async function getContent(sessionId: string): Promise<Load> {
  try {
    const res = await fetch(`/api/intelligence/content?sessionId=${encodeURIComponent(sessionId)}`, { cache: "no-store" });
    const json = (await res.json().catch(() => ({}))) as { content?: ContentIntel; writing?: boolean; error?: string };
    if (res.ok && json.content) return { state: "done", data: json.content, writing: Boolean(json.writing) };
    return { state: "error", message: json.error || "Couldn't load the content tools. Please try again." };
  } catch {
    return { state: "error", message: "Couldn't reach Loop Launch. Check your connection and try again." };
  }
}

/** Where a post idea or caption will be, while Loopy writes it */
function StillWriting({ children }: { children: string }) {
  return (
    <div className="text-soft">
      <LatticeLoader label={children} pattern="orbit" fontSize={13} />
      <p className="mt-1 text-[13px] text-muted">Google&apos;s AI is busy, so this can take a few minutes. They&apos;ll appear here.</p>
    </div>
  );
}

/** The shape of what's coming, in the tool's colour: the real thing then fades in right over it. */
function Skeleton({ tool }: { tool: ContentTool }) {
  const block = "rounded-[10px] motion-safe:animate-pulse";
  const tint = { background: TINT[TOOL[tool].tone] };
  const grey = { background: "var(--c-field)" };
  return (
    <div aria-hidden="true">
      {tool === "time" && (
        <>
          <div className={`${block} h-[250px] flex items-end gap-[3px] p-5`} style={tint}>
            {Array.from({ length: 24 }, (_, i) => (
              <span key={i} className="flex-1 rounded-t-[3px] bg-purple-skel" style={{ height: `${14 + Math.round(16 * (1 + Math.sin(i / 3.2 - 1.6)))}%` }} />
            ))}
          </div>
          <div className={`${block} mt-7 h-4 w-36`} style={grey} />
          <div className="mt-3 flex items-end gap-1.5 h-32">
            {Array.from({ length: 12 }, (_, i) => (
              <span key={i} className={`${block} flex-1`} style={{ ...grey, height: `${40 + ((i * 37) % 55)}%` }} />
            ))}
          </div>
        </>
      )}
      {tool === "videos" && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <div key={i} className="rounded-[10px] bg-raised overflow-hidden">
              <div className="aspect-video motion-safe:animate-pulse" style={tint} />
              <div className="p-3.5 space-y-2">
                <div className={`${block} h-4 w-11/12`} style={{ background: "var(--c-line)" }} />
                <div className={`${block} h-3 w-1/2`} style={{ background: "var(--c-line)" }} />
              </div>
            </div>
          ))}
        </div>
      )}
      {tool === "news" && (
        <div className="space-y-3">
          {Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="rounded-[10px] bg-raised p-4">
              <div className={`${block} h-3 w-32`} style={{ background: "var(--c-line)" }} />
              <div className={`${block} mt-2.5 h-4 w-10/12`} style={{ background: "var(--c-line)" }} />
              <div className={`${block} mt-4 h-16`} style={tint} />
            </div>
          ))}
        </div>
      )}
      {tool === "keywords" && (
        <div className="flex flex-wrap gap-2">
          {[132, 168, 104, 148, 190, 120, 156, 98, 176, 140].map((w, i) => (
            <span key={i} className="h-9 rounded-full motion-safe:animate-pulse" style={{ ...tint, width: w }} />
          ))}
        </div>
      )}
    </div>
  );
}

export function ContentTools({ tool, onToolChange, onClose, sessionId, companyName, onAsk, origin, onLoaded }: ContentToolsProps) {
  const reduce = useReducedMotion();
  const open = tool !== null;
  const [load, setLoad] = useState<Load>({ state: "idle" });
  const loadedFor = useRef<string | null>(null);
  const { copied, copy } = useCopy();

  const fetchContent = useCallback(() => {
    loadedFor.current = sessionId;
    setLoad({ state: "loading" });
    getContent(sessionId).then(setLoad);
  }, [sessionId]);
  useEffect(() => {
    if (load.state === "done") onLoaded?.(load.data);
  }, [load, onLoaded]);

  // Loads once per analysis, the first time the window opens.
  useEffect(() => {
    if (!open || loadedFor.current === sessionId) return;
    const t = window.setTimeout(fetchContent, 0);
    return () => window.clearTimeout(t);
  }, [open, sessionId, fetchContent]);

  // The post ideas and captions follow the searches: look again until they're in.
  useEffect(() => {
    if (!open || load.state !== "done" || !load.writing) return;
    let gone = false;
    const t = window.setTimeout(async () => {
      const next = await getContent(sessionId);
      // A failed look changes nothing on screen; the next one may work.
      if (!gone) setLoad(next.state === "done" ? next : { ...load });
    }, LOOK_AGAIN_MS);
    return () => {
      gone = true;
      window.clearTimeout(t);
    };
  }, [open, sessionId, load]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, onClose]);

  // The keyboard moves into the window, and goes back to what opened it
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    dialog.current?.focus({ preventScroll: true });
    return () => {
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, [open]);

  const tabsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!tool) return;
    tabsRef.current?.querySelector<HTMLElement>(`[data-tool="${tool}"]`)?.scrollIntoView({ block: "nearest", inline: "nearest", behavior: reduce ? "auto" : "smooth" });
  }, [tool, reduce]);

  const data = load.state === "done" ? load.data : null;
  const ask = (prompt: string) => {
    onClose();
    onAsk(prompt);
  };

  // From the middle of what was pressed to the middle of the screen, where the window sits
  const from =
    origin && typeof window !== "undefined"
      ? { x: origin.x - window.innerWidth / 2, y: origin.y - window.innerHeight / 2, scale: 0.32, opacity: 0 }
      : { x: 0, y: 18, scale: 0.97, opacity: 0 };
  const shown = tool ?? "time";

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-[70] flex items-center justify-center p-3 sm:p-6 bg-scrim"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          data-lenis-prevent
        >
          <motion.div
            ref={dialog}
            tabIndex={-1}
            role="dialog"
            aria-modal="true"
            aria-label="Content tools"
            className="relative w-full max-w-3xl h-full sm:h-auto sm:max-h-full flex flex-col rounded-[12px] bg-surface overflow-hidden outline-none"
            initial={reduce ? false : from}
            animate={{ x: 0, y: 0, scale: 1, opacity: 1 }}
            exit={reduce ? { opacity: 0 } : { ...from, transition: { duration: 0.22, ease: [0.5, 0, 0.75, 0] } }}
            transition={{ type: "spring", stiffness: 300, damping: 30, opacity: { duration: 0.16 } }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 px-4 sm:px-6 pt-4 shrink-0">
              <div className="min-w-0">
                <h2 className={`${display} text-[18px] leading-tight font-semibold text-ink truncate`}>Content tools</h2>
                <p className="mt-0.5 text-[14px] leading-snug text-soft truncate">
                  {data ? `For "${data.term}" on Google ${data.country}` : `For ${companyName}`}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-soft hover:text-ink hover:bg-field transition-colors cursor-pointer"
                aria-label="Close content tools"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* A tab per tool; the pill glides to the one picked and takes its colour on the way */}
            <div ref={tabsRef} className="px-3 sm:px-5 pt-3 shrink-0 overflow-x-auto [scrollbar-width:none]" role="tablist" aria-label="Content tools">
              <div className="flex gap-1 w-max">
                {TOOLS.map((id) => {
                  const active = tool === id;
                  const { Icon, tone, title } = TOOL[id];
                  return (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      data-tool={id}
                      aria-selected={active}
                      onClick={() => onToolChange(id)}
                      className={`relative inline-flex items-center gap-2 h-10 px-3.5 rounded-full text-[14px] font-semibold whitespace-nowrap transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ink ${
                        active ? "" : "text-soft hover:text-ink"
                      }`}
                      style={active ? { color: MARK[tone] } : undefined}
                    >
                      {active && (
                        <motion.span
                          layoutId="content-tab"
                          initial={false}
                          animate={{ backgroundColor: TINT[tone] }}
                          transition={SLIDE}
                          className="absolute inset-0 rounded-full"
                          aria-hidden="true"
                        />
                      )}
                      <Icon className="relative w-4 h-4" aria-hidden="true" />
                      <span className="relative">{title}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-4 sm:px-6 py-5">
              {load.state === "error" ? (
                <div className="py-14 flex flex-col items-center gap-3 text-center">
                  <p className="text-[15px] leading-relaxed text-soft max-w-sm">{load.message}</p>
                  <button type="button" onClick={fetchContent} className={SMALL_BUTTON}>
                    <RotateCcw className="w-4 h-4" aria-hidden="true" />
                    Try again
                  </button>
                </div>
              ) : (
                // popLayout: the skeleton stays put and fades while the real thing lands over it
                <AnimatePresence mode="popLayout" initial={false}>
                  {load.state === "done" ? (
                    <motion.div
                      key={shown}
                      initial={reduce ? false : { opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, transition: { duration: 0.12 } }}
                      transition={{ duration: 0.26, ease: EASE_OUT }}
                    >
                      {shown === "time" && <BestTime data={load.data} />}
                      {shown === "videos" && <Videos data={load.data} onAsk={ask} company={companyName} />}
                      {shown === "news" && <News data={load.data} writing={load.writing} onAsk={ask} company={companyName} copied={copied} onCopy={copy} />}
                      {shown === "keywords" && <Keywords data={load.data} writing={load.writing} copied={copied} onCopy={copy} />}
                    </motion.div>
                  ) : (
                    <motion.div key="skeleton" exit={{ opacity: 0 }} transition={{ duration: 0.35 }}>
                      <div className="mb-5 text-soft">
                        <LatticeLoader label="Searching Google, YouTube and the news" pattern="orbit" fontSize={15} />
                        <p className="mt-1 text-[14px] text-muted">This takes about 15 seconds, once. After that it opens instantly.</p>
                      </div>
                      <Skeleton tool={shown} />
                    </motion.div>
                  )}
                </AnimatePresence>
              )}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
