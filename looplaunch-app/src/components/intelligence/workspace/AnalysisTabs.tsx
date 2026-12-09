"use client";

import { useRef } from "react";
import { motion } from "motion/react";
import type { AnalysisSection } from "@/lib/intelligence/types";
import { TABS } from "./tabs";

/**
 * The analysis page's tabs: text labels on a full-width rule, the open one brighter, with an ink
 * underline that slides to it. Arrow keys move between them, as on any tab list.
 */
export function AnalysisTabs({ tab, onChange }: { tab: AnalysisSection; onChange: (tab: AnalysisSection) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    const last = TABS.length - 1;
    const to = e.key === "ArrowRight" ? (i === last ? 0 : i + 1) : e.key === "ArrowLeft" ? (i === 0 ? last : i - 1) : e.key === "Home" ? 0 : e.key === "End" ? last : null;
    if (to === null) return;
    e.preventDefault();
    refs.current[to]?.focus();
    onChange(TABS[to].id);
  };

  return (
    <div role="tablist" aria-label="Your analysis" className="flex gap-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
      {TABS.map((t, i) => {
        const active = t.id === tab;
        return (
          <button
            key={t.id}
            ref={(el) => {
              refs.current[i] = el;
            }}
            type="button"
            role="tab"
            id={`tab-${t.id}`}
            aria-selected={active}
            aria-controls={`panel-${t.id}`}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(t.id)}
            onKeyDown={(e) => onKeyDown(e, i)}
            className={`relative shrink-0 h-12 px-3 first:pl-0 text-[15px] font-medium whitespace-nowrap transition-colors duration-200 cursor-pointer outline-none focus-visible:text-[#F4F4F5] focus-visible:underline focus-visible:underline-offset-8 ${
              active ? "text-[#F4F4F5]" : "text-[#8B8B94] hover:text-[#D4D4D8]"
            }`}
          >
            {t.label}
            {active && (
              <motion.span
                layoutId="analysis-tab"
                transition={{ type: "spring", stiffness: 520, damping: 42 }}
                className={`absolute -bottom-px h-0.5 rounded-full bg-[#F4F4F5] right-3 ${i === 0 ? "left-0" : "left-3"}`}
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
  );
}
