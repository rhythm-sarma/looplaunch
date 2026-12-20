"use client";

import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { ChevronDown, ExternalLink } from "lucide-react";
import type { ChatMessage } from "@/lib/intelligence/types";
import { EASE_OUT } from "./tabs";

/**
 * "What this is based on" under an answer: its evidence and sources, folded into one row until opened.
 * `bare` drops the rule and the space above it, for a place that sets its own.
 */
export function AnswerBasis({ message, bare = false }: { message: ChatMessage; bare?: boolean }) {
  const [open, setOpen] = useState(false);
  const evidence = message.evidence ?? [];
  const sources = message.sources ?? [];
  const count = evidence.length + sources.length;
  if (count === 0) return null;

  return (
    <div className={bare ? undefined : "mt-5 pt-4 border-t border-hair"}>
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="w-full flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 text-left cursor-pointer group"
      >
        <span className="inline-flex items-center gap-1.5 text-[14px] text-body font-medium group-hover:text-ink transition-colors">
          What this is based on
          <span className="text-muted font-normal tabular-nums">({count})</span>
          <ChevronDown className={`w-4 h-4 text-muted transition-transform duration-200 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
        </span>
        {message.researchStatus === "success" && <span className="text-[12px] text-muted">Checked against live web research</span>}
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.26, ease: EASE_OUT }}
            className="overflow-hidden"
          >
            {evidence.length > 0 && (
              <div className="pt-2.5 space-y-2">
                {evidence.map((ev, i) => (
                  <div key={i} className="bg-raised rounded-[10px] px-4 py-3 text-[13px] space-y-1 [overflow-wrap:anywhere]">
                    <p className="text-body leading-relaxed">{ev.insight}</p>
                    {ev.url ? (
                      <div className="flex items-center gap-1 min-w-0 text-[12px] text-muted">
                        <span className="shrink-0">Source:</span>
                        <a
                          href={ev.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-soft hover:text-ink underline underline-offset-2 truncate flex items-center gap-1 max-w-[90%]"
                          title={ev.url}
                        >
                          <span className="truncate">{ev.source || ev.url}</span>
                          <ExternalLink className="w-3 h-3 shrink-0 opacity-70" aria-hidden="true" />
                        </a>
                      </div>
                    ) : (
                      <p className="text-[12px] text-muted">Source: {ev.source}</p>
                    )}
                  </div>
                ))}
              </div>
            )}
            {sources.length > 0 && (
              <div className="mt-4">
                <span className="text-[14px] text-body font-medium block mb-2">Sources</span>
                <div className="flex flex-wrap gap-1.5">
                  {sources.map((s, i) => (
                    <a
                      key={i}
                      href={s.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 h-8 px-3 rounded-full bg-field hover:bg-hover text-[13px] text-soft hover:text-ink transition-colors max-w-full sm:max-w-[280px]"
                      title={`${s.title} · ${s.url}`}
                    >
                      <span className="truncate">{s.title || s.source}</span>
                      <ExternalLink className="w-3 h-3 shrink-0 opacity-60" aria-hidden="true" />
                    </a>
                  ))}
                </div>
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
