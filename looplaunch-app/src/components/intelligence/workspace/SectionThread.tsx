"use client";

import { motion } from "motion/react";
import { ChevronRight, Copy } from "lucide-react";
import type { ThreadTurn } from "@/lib/intelligence/plan";
import type { AnalysisSection, ChatMessage } from "@/lib/intelligence/types";
import { LoopyMascot } from "@/components/loopy/LoopyMascot";
import { LoopyTip } from "@/components/loopy/LoopyTip";
import LatticeLoader from "@/components/reactbits/LatticeLoader";
import { MiniTick } from "@/components/ui/MiniTick";
import { Tip } from "@/components/ui/Tip";
import { MarkdownContent } from "../MarkdownContent";
import { AnswerBasis } from "./AnswerBasis";
import { EASE_OUT, STARTERS, THREAD_TITLE } from "./tabs";

interface SectionThreadProps {
  section: AnalysisSection;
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
  /** No starter questions yet (the Content tab before its scripts) */
  hideStarters?: boolean;
}

/** Questions worth asking next: Loopy's own, topped up with the tab's starters. */
function nextQuestions(answer: ChatMessage | undefined, section: AnalysisSection): string[] {
  const own = (answer?.followUpQuestions ?? []).filter((q) => !/14[- ]day|scripts? for the recommended/i.test(q));
  const seen = new Set(own.map((q) => q.toLowerCase()));
  return [...own, ...STARTERS[section].filter((q) => !seen.has(q.toLowerCase()))].slice(0, 3);
}

function Chips({ items, onAsk, busy, label }: { items: string[]; onAsk: (q: string) => void; busy: boolean; label: string }) {
  return (
    <div>
      <span className="block text-[14px] text-[#D4D4D8] font-medium mb-2">{label}</span>
      <div className="flex flex-wrap gap-2">
        {items.map((q, i) => (
          <button
            key={q}
            type="button"
            onClick={() => onAsk(q)}
            disabled={busy}
            style={{ "--d": `${0.15 + i * 0.05}s` } as React.CSSProperties}
            className="group ll-rise text-[13px] min-h-9 px-3.5 py-1.5 rounded-full bg-[#1C1C21] hover:bg-[#232329] text-[#D4D4D8] hover:text-[#F4F4F5] active:scale-[0.98] disabled:opacity-50 disabled:cursor-not-allowed transition flex items-center gap-1 cursor-pointer text-left"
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

/**
 * One tab's own questions and Loopy's answers, under the tab's content: each question a card with
 * its answer, so it reads as notes on this part of the plan rather than a chat.
 */
export function SectionThread({ section, turns, baseCount, latestStreamingId, isAsking, busy, copiedId, onCopy, onAsk, hideStarters = false }: SectionThreadProps) {
  const lastAnswered = turns.findLastIndex((t) => t.answer);
  const last = turns.at(-1);

  return (
    <section aria-labelledby={`thread-title-${section}`} className="mt-12">
      <h2 id={`thread-title-${section}`} className="text-[16px] font-semibold text-[#F4F4F5]">
        {THREAD_TITLE[section]}
      </h2>

      {turns.length === 0 ? (
        !hideStarters && (
          <div className="mt-3">
            <p className="mb-4 text-[14px] leading-relaxed text-[#B4B4BC]">Ask anything in the bar below. Loopy answers with this tab in mind.</p>
            <Chips items={STARTERS[section]} onAsk={onAsk} busy={busy} label="Start with" />
          </div>
        )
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
                className="rounded-[20px] bg-[#111114] p-5 sm:p-6"
              >
                {turn.question && (
                  <h3 className="text-[16px] leading-snug font-semibold text-[#F4F4F5] whitespace-pre-wrap [overflow-wrap:anywhere]">{turn.question.content}</h3>
                )}
                {answer ? (
                  <div className={turn.question ? "mt-4" : ""}>
                    <div className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-2">
                        <LoopyMascot size={22} mood={animateIn ? "cheer" : "still"} />
                        <span className="text-[14px] font-semibold text-[#F4F4F5]">Loopy</span>
                      </span>
                      <span className="flex items-center gap-1">
                        {answer.timestamp && (
                          <time dateTime={answer.timestamp} className="text-[12px] text-[#8B8B94] tabular-nums mr-1">
                            {new Date(answer.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
                          </time>
                        )}
                        <Tip label="Copy answer">
                          <button
                            type="button"
                            onClick={() => onCopy(answer)}
                            aria-label={copiedId === answer.id ? "Copied" : "Copy answer"}
                            className="w-8 h-8 rounded-full flex items-center justify-center text-[#8B8B94] hover:text-[#F4F4F5] hover:bg-[#1C1C21] active:scale-90 transition cursor-pointer"
                          >
                            {copiedId === answer.id ? <MiniTick size={16} /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
                          </button>
                        </Tip>
                      </span>
                    </div>
                    <div className="mt-3">
                      {/* Loopy's tip sits on the newest real answer, not on a reply to "ok" */}
                      {i === lastAnswered && answer.queryIntent !== "small_talk" && <LoopyTip key={answer.id} content={answer.content} seed={answer.id} />}
                      <MarkdownContent content={answer.content} animate={answer.id === latestStreamingId} />
                      <AnswerBasis message={answer} />
                    </div>
                  </div>
                ) : pending ? (
                  <div className="mt-4 flex items-center gap-3 text-[#B4B4BC]" aria-live="polite">
                    <LoopyMascot size={28} mood="float" />
                    <LatticeLoader label="Loopy is working on your answer" pattern="orbit" fontSize={14} />
                  </div>
                ) : (
                  <p className="mt-3 text-[14px] text-[#B4B4BC]">
                    This one didn&apos;t get an answer.{" "}
                    {turn.question && (
                      <button
                        type="button"
                        onClick={() => onAsk(turn.question!.content)}
                        disabled={busy}
                        className="text-[#F4F4F5] underline underline-offset-4 decoration-[#52525B] hover:decoration-[#F4F4F5] disabled:opacity-50 cursor-pointer"
                      >
                        Ask again
                      </button>
                    )}
                  </p>
                )}
              </motion.article>
            );
          })}
          {last?.answer && !isAsking && (
            <div className="pt-2">
              <Chips items={nextQuestions(last.answer, section)} onAsk={onAsk} busy={busy} label="Ask Loopy next" />
            </div>
          )}
        </div>
      )}
      <div id={`thread-end-${section}`} className="scroll-mb-40" />
    </section>
  );
}
