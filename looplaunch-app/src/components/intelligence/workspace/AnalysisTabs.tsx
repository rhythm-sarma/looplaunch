"use client";

import { useEffect, useRef, useState } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { AnalysisSection } from "@/lib/intelligence/types";
import { TABS } from "./tabs";

/** Room kept beside the open tab when the row scrolls to it: more than the arrow at a cut-off edge takes */
const EDGE = 44;

/**
 * The analysis page's tabs: text labels on a full-width rule, the open one brighter, with an ink
 * underline that slides to it. Arrow keys move between them, as on any tab list.
 * Five tabs don't fit a phone (since 2026-12-23), so the row scrolls: the open tab is always brought
 * into view, and an edge with more tabs behind it shows an arrow that scrolls the row on.
 */
export function AnalysisTabs({ tab, onChange }: { tab: AnalysisSection; onChange: (tab: AnalysisSection) => void }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const list = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  // Whether tabs are hidden past either edge
  const [cut, setCut] = useState({ left: false, right: false });
  const placed = useRef(false);

  const measure = () => {
    const el = list.current;
    if (!el) return;
    const left = el.scrollLeft > 1;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
    setCut((c) => (c.left === left && c.right === right ? c : { left, right }));
  };

  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Bring the open tab into view: on the first paint at once, after that with a short scroll
  useEffect(() => {
    const el = list.current;
    const button = refs.current[TABS.findIndex((t) => t.id === tab)];
    if (!el || !button) return;
    const start = button.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    const end = start + button.offsetWidth;
    const to = start - EDGE < el.scrollLeft ? start - EDGE : end + EDGE > el.scrollLeft + el.clientWidth ? end + EDGE - el.clientWidth : null;
    if (to !== null) el.scrollTo({ left: Math.max(0, to), behavior: placed.current && !reduce ? "smooth" : "instant" });
    placed.current = true;
    measure();
  }, [tab, reduce]);

  const nudge = (dir: 1 | -1) => list.current?.scrollBy({ left: dir * list.current.clientWidth * 0.6, behavior: reduce ? "instant" : "smooth" });

  const onKeyDown = (e: React.KeyboardEvent, i: number) => {
    const last = TABS.length - 1;
    const to = e.key === "ArrowRight" ? (i === last ? 0 : i + 1) : e.key === "ArrowLeft" ? (i === 0 ? last : i - 1) : e.key === "Home" ? 0 : e.key === "End" ? last : null;
    if (to === null) return;
    e.preventDefault();
    refs.current[to]?.focus();
    onChange(TABS[to].id);
  };

  return (
    <div className="relative">
    <div
      ref={list}
      role="tablist"
      aria-label="Your analysis"
      onScroll={measure}
      // Snaps so a tab always starts just past the arrow, never a sliver of one
      className="flex gap-1 overflow-x-auto overscroll-x-contain snap-x snap-mandatory scroll-px-9 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
    >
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
            className={`relative shrink-0 snap-start h-12 px-3 first:pl-0 text-[15px] font-medium whitespace-nowrap transition-colors duration-200 cursor-pointer outline-none focus-visible:text-ink focus-visible:underline focus-visible:underline-offset-8 ${
              active ? "text-ink" : "text-muted hover:text-body"
            }`}
          >
            {t.label}
            {active && (
              <motion.span
                layoutId="analysis-tab"
                transition={{ type: "spring", stiffness: 520, damping: 42 }}
                className={`absolute -bottom-px h-0.5 rounded-full bg-ink right-3 ${i === 0 ? "left-0" : "left-3"}`}
                aria-hidden="true"
              />
            )}
          </button>
        );
      })}
    </div>
      {/* More tabs past an edge: an arrow on the page's own colour scrolls the row on (the tabs themselves take the keys) */}
      {(["left", "right"] as const).map((side) =>
        cut[side] ? (
          <button
            key={side}
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={() => nudge(side === "left" ? -1 : 1)}
            className={`absolute inset-y-0 ${side === "left" ? "left-0 justify-start" : "right-0 justify-end"} w-9 flex items-center bg-page text-muted hover:text-ink transition-colors cursor-pointer touch-manipulation`}
          >
            {side === "left" ? <ChevronLeft className="w-4 h-4" /> : <ChevronRight className="w-4 h-4" />}
          </button>
        ) : null,
      )}
    </div>
  );
}
