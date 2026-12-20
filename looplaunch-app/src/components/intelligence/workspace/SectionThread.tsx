"use client";

import { useEffect, useRef } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowRight, Clapperboard, ChevronRight, Copy, FileSpreadsheet, MessageCircle } from "lucide-react";
import { isScriptSet, type ThreadTurn } from "@/lib/intelligence/plan";
import { isContentRedirect, isScriptSetRequest, strategySuggestions } from "@/lib/intelligence/strategy-chat";
import type { AskSection, ChatMessage } from "@/lib/intelligence/types";
import { LoopyMascot } from "@/components/loopy/LoopyMascot";
import { LoopyTip } from "@/components/loopy/LoopyTip";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { Magnetic } from "@/components/ui/Magnetic";
import { MiniTick } from "@/components/ui/MiniTick";
import { ProgressButton, type ProgressState } from "@/components/ui/ProgressButton";
import { Tip } from "@/components/ui/Tip";
import { AnswerBody } from "./AnswerBody";
import { AnswerBasis } from "./AnswerBasis";
import { sectionTitle } from "./display-font";
import { MARK, TINT } from "./plan-look";
import { CONTENT_STARTERS, EASE_OUT, THREAD_INTRO, THREAD_TITLE } from "./tabs";

interface SectionThreadProps {
  section: AskSection;
  turns: ThreadTurn[];
  /** How many messages were saved when the page opened: turns among them don't animate in */
  baseCount: number | null;
  /** The answer that just arrived types itself out */
  latestStreamingId: string | null;
  /** A question from this tab is being answered */
  isAsking: boolean;
  /** Any question is being answered: one at a time */
  busy: boolean;
  copiedId: string | null;
  onCopy: (answer: ChatMessage) => void;
  onAsk: (question: string) => void;
  /** The strategy has its scripts on the Content tab */
  hasScripts?: boolean;
  /** Opens the Content tab, with a question ready in its bar when there's one to carry over */
  onOpenContent?: (question?: string) => void;
  /** More than one week is written: the newest week's answers offer them all in one Excel file */
  excel?: { weeks: number; answerIds: string[]; state: ProgressState; onDownload: () => void };
}

/**
 * Questions worth asking next. On Strategy: only the big decisions (strategy-chat.ts). On Content:
 * Loopy's own follow-ups, topped up with the tab's starters.
 */
function suggestions(section: AskSection, turns: ThreadTurn[], hasScripts: boolean): string[] {
  const asked = turns.flatMap((t) => (t.question ? [t.question.content] : []));
  const followUps = turns.at(-1)?.answer?.followUpQuestions ?? [];
  if (section === "strategy") return strategySuggestions(followUps, asked);
  const own = followUps.filter((q) => !/14[- ]day|scripts? for the recommended/i.test(q));
  const seen = new Set([...own, ...asked].map((q) => q.toLowerCase()));
  const starters = hasScripts ? CONTENT_STARTERS.withScripts : CONTENT_STARTERS.beforeScripts;
  return [...own, ...starters.filter((q) => !seen.has(q.toLowerCase()))].slice(0, 3);
}

function Chips({ items, onAsk, busy, label }: { items: string[]; onAsk: (q: string) => void; busy: boolean; label: string }) {
  return (
    <div>
      <span className="block text-[14px] text-body font-medium mb-2">{label}</span>
      <div className="flex flex-wrap gap-2">
        {items.map((q, i) => (
          <button
            key={q}
            type="button"
            onClick={() => onAsk(q)}
            disabled={busy}
            style={{ "--d": `${0.15 + i * 0.05}s` } as React.CSSProperties}
            className="group ll-rise text-[13px] min-h-9 px-3.5 py-1.5 rounded-full bg-field hover:bg-hover text-body hover:text-ink active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center gap-1 cursor-pointer text-left"
          >
            <span>{q}</span>
            <ChevronRight
              className="w-3.5 h-3.5 opacity-50 shrink-0 transition-transform duration-200 group-hover:translate-x-[3px] group-disabled:translate-x-0"
              aria-hidden="true"
            />
          </button>
        ))}
      </div>
    </div>
  );
}

/** Under "you can ask me about that in the Content section": goes there with their question ready to send. */
function OpenContent({ question, hasScripts, follow, onOpen }: { question?: string; hasScripts: boolean; follow: boolean; onOpen: (question?: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  // It has just arrived under the question, which sits right above the message bar: bring the button out from behind it
  useEffect(() => {
    if (follow) ref.current?.scrollIntoView({ behavior: reduce ? "instant" : "smooth", block: "nearest" });
  }, [follow, reduce]);
  // Asking for the whole set before it's written: the slider does that, so there's nothing to carry over
  const carry = question && (hasScripts || !isScriptSetRequest(question)) ? question : undefined;
  return (
    <div ref={ref} className="mt-4 scroll-mb-40">
      <Magnetic>
        <button
          type="button"
          onClick={() => onOpen(carry)}
          className="group inline-flex items-center gap-2 min-h-10 pl-3.5 pr-4 rounded-full text-[14px] font-semibold active:scale-[0.97] transition-transform cursor-pointer touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-ink"
          style={{ background: TINT.pink, color: MARK.pink }}
        >
          <Clapperboard className="w-4 h-4 shrink-0" aria-hidden="true" />
          {carry ? "Ask it in Content" : "Open Content"}
          <ArrowRight className="w-4 h-4 shrink-0 transition-transform duration-200 group-hover:translate-x-[3px]" aria-hidden="true" />
        </button>
      </Magnetic>
    </div>
  );
}

/**
 * One tab's own questions and Loopy's answers, under the tab's content: each question a card with
 * its answer, so it reads as notes on this part of the plan rather than a chat.
 */
export function SectionThread({
  section,
  turns,
  baseCount,
  latestStreamingId,
  isAsking,
  busy,
  copiedId,
  onCopy,
  onAsk,
  hasScripts = false,
  onOpenContent,
  excel,
}: SectionThreadProps) {
  const lastAnswered = turns.findLastIndex((t) => t.answer);
  const last = turns.at(-1);
  const next = suggestions(section, turns, hasScripts);

  return (
    <section aria-labelledby={`thread-title-${section}`} className="mt-10 @2xl:mt-12">
      <h2 id={`thread-title-${section}`} className={sectionTitle}>
        {THREAD_TITLE[section]}
      </h2>

      {turns.length === 0 ? (
        <div className="mt-2">
          <p className="mb-4 max-w-[64ch] text-[15px] leading-relaxed text-soft text-pretty">{THREAD_INTRO[section]}</p>
          <Chips items={next} onAsk={onAsk} busy={busy} label="Start with" />
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {turns.map((turn, i) => {
            const answer = turn.answer;
            const animateIn = baseCount === null || turn.index >= baseCount;
            const pending = !answer && isAsking && i === turns.length - 1;
            return (
              <motion.article
                key={turn.question?.id ?? answer?.id ?? i}
                initial={animateIn ? { opacity: 0, y: 12 } : false}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.32, ease: EASE_OUT }}
                className="rounded-[12px] bg-surface"
              >
                {turn.question && (
                  // The question in its own band, so it's clear which words are theirs and which are Loopy's
                  <h3 className="flex gap-3 rounded-t-[12px] bg-field px-5 sm:px-6 py-4 text-[16px] leading-snug font-semibold text-ink">
                    <MessageCircle className="w-[18px] h-[18px] mt-0.5 shrink-0 text-muted" aria-hidden="true" />
                    <span className="min-w-0 whitespace-pre-wrap text-pretty [overflow-wrap:anywhere]">{turn.question.content}</span>
                  </h3>
                )}
                <div className="p-5 sm:p-6">
                {answer ? (
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2">
                        <LoopyMascot size={22} mood={animateIn ? "cheer" : "still"} lazy />
                        <span className="text-[14px] font-semibold text-ink">Loopy</span>
                      </span>
                      <span className="flex items-center gap-1">
                        {answer.timestamp && (
                          <time dateTime={answer.timestamp} className="text-[12px] text-muted tabular-nums mr-1">
                            {new Date(answer.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </time>
                        )}
                        <Tip label="Copy answer">
                          <button
                            type="button"
                            onClick={() => onCopy(answer)}
                            aria-label={copiedId === answer.id ? "Copied" : "Copy answer"}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-muted hover:text-ink hover:bg-field active:scale-90 transition cursor-pointer"
                          >
                            {copiedId === answer.id ? <MiniTick size={16} /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                          </button>
                        </Tip>
                      </span>
                    </div>
                    <div className="mt-3">
                      {/* Scripts written in chat on another tab (before 2026-12-13): the ones to film are on the Content tab */}
                      {section !== "content" && isScriptSet(answer.content) && (
                        <div className="mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-[8px] bg-raised px-4 py-3">
                          <p className="flex gap-2.5 text-[14px] leading-snug text-body">
                            <Clapperboard className="w-4 h-4 mt-0.5 shrink-0 text-muted" aria-hidden="true" />
                            <span>
                              {hasScripts
                                ? "Loopy wrote these in chat, before scripts had their own tab. The scripts to film are on the Content tab, and every tab uses those."
                                : "Loopy wrote these in chat. When you write your scripts on the Content tab, Loopy keeps these videos."}
                            </span>
                          </p>
                          {onOpenContent && (
                            <button
                              type="button"
                              onClick={() => onOpenContent()}
                              className="shrink-0 self-start sm:self-auto inline-flex items-center gap-1 text-[14px] font-medium text-ink hover:underline underline-offset-4 cursor-pointer"
                            >
                              Open Content
                              <ChevronRight className="w-4 h-4" aria-hidden="true" />
                            </button>
                          )}
                        </div>
                      )}
                      {/* Loopy's tip sits on the newest real answer, not on a reply to "ok" or a "that's in Content" */}
                      {i === lastAnswered && answer.queryIntent !== "small_talk" && !isContentRedirect(answer) && <LoopyTip key={answer.id} content={answer.content} seed={answer.id} />}
                      <AnswerBody content={answer.content} animate={answer.id === latestStreamingId} />
                      {isContentRedirect(answer) && onOpenContent ? (
                        <OpenContent question={turn.question?.content} hasScripts={hasScripts} follow={answer.id === latestStreamingId} onOpen={onOpenContent} />
                      ) : (
                        <AnswerBasis message={answer} />
                      )}
                      {excel && excel.answerIds.includes(answer.id) && (
                        <div className="mt-4">
                          <ProgressButton
                            state={excel.state}
                            label={`Download ${excel.weeks === 2 ? "both" : `all ${excel.weeks}`} weeks in Excel`}
                            busyLabel="Making your Excel file…"
                            doneLabel="Downloaded"
                            icon={<FileSpreadsheet className="w-4 h-4 text-soft" aria-hidden="true" />}
                            onClick={excel.onDownload}
                            seconds={1}
                          />
                        </div>
                      )}
                    </div>
                  </div>
                ) : pending ? (
                  <div className="flex items-center gap-3 text-soft" aria-live="polite">
                    <LoopyMascot size={28} mood="float" lazy />
                    <LatticeLoader label="Loopy is working on your answer" pattern="orbit" fontSize={14} />
                  </div>
                ) : (
                  <p className="text-[14px] text-soft">
                    This one didn&apos;t get an answer.{" "}
                    {turn.question && (
                      <button
                        type="button"
                        onClick={() => onAsk(turn.question!.content)}
                        disabled={busy}
                        className="text-ink underline underline-offset-4 decoration-faint hover:decoration-ink disabled:opacity-50 cursor-pointer"
                      >
                        Ask again
                      </button>
                    )}
                  </p>
                )}
                </div>
              </motion.article>
            );
          })}
          {last?.answer && !isAsking && next.length > 0 && (
            <div className="pt-2">
              <Chips items={next} onAsk={onAsk} busy={busy} label="Ask Loopy next" />
            </div>
          )}
        </div>
      )}
      <div id={`thread-end-${section}`} className="scroll-mb-40" />
    </section>
  );
}
