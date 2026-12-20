"use client";

import { createContext, useCallback, useContext, useMemo, useState, type CSSProperties, type ReactNode } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { HISTORY_COLUMNS } from "./history-columns";

interface HistoryItem {
  id: string;
  ready: boolean;
  /** The row itself, drawn on the server */
  row: ReactNode;
}

/** Takes an analysis off the list straight away, and puts it back if it couldn't be deleted. */
const RemoveContext = createContext<{ hide: (id: string) => void; restore: (id: string) => void }>({ hide: () => {}, restore: () => {} });
export const useHistoryRemoval = () => useContext(RemoveContext);

/**
 * The History header and its rows. Deleting takes the row (and its place in the counts) away at
 * once, before the server answers; if that fails, it comes back.
 */
export function HistoryList({ items, empty }: { items: HistoryItem[]; empty: ReactNode }) {
  const reduce = useReducedMotion();
  const [gone, setGone] = useState<ReadonlySet<string>>(new Set());
  const hide = useCallback((id: string) => setGone((prev) => new Set(prev).add(id)), []);
  const restore = useCallback((id: string) => setGone((prev) => new Set([...prev].filter((other) => other !== id))), []);
  const removal = useMemo(() => ({ hide, restore }), [hide, restore]);

  const shown = items.filter((item) => !gone.has(item.id));
  const ready = shown.filter((item) => item.ready).length;

  return (
    <RemoveContext.Provider value={removal}>
      {/* The top bar already carries New analysis, so the header only names the page */}
      <header className="mb-8">
        <h1 className="text-[26px] sm:text-[30px] leading-tight font-semibold tracking-[-0.02em]">History</h1>
        <p className="mt-2 text-[16px] leading-6 text-soft" aria-live="polite">
          {shown.length === 0
            ? "Every analysis you run is kept here, with its chat."
            : `${shown.length} ${shown.length === 1 ? "analysis" : "analyses"}, ${ready} with a strategy ready. Open one to keep asking Loopy about it.`}
        </p>
      </header>

      {shown.length === 0 ? (
        empty
      ) : (
        <section className="rounded-[20px] bg-surface p-2 sm:p-3" aria-label="Your analyses">
          <div className={`hidden sm:grid ${HISTORY_COLUMNS} gap-x-4 pl-4 pr-14 pt-1 pb-2.5 text-[12px] text-muted`} aria-hidden="true">
            <span>Analysis</span>
            <span>Research</span>
            <span className="text-right">Questions</span>
            <span className="text-right">Status</span>
          </div>
          {/* Each row carries the gap under it, so the list closes smoothly when one goes */}
          <ul className="-mb-2">
            <AnimatePresence initial={false}>
              {shown.map((item) => (
                <motion.li
                  key={item.id}
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0, overflow: "hidden" }}
                  transition={{ duration: reduce ? 0 : 0.26, ease: [0.22, 1, 0.36, 1] }}
                >
                  <div className="row-in pb-2" style={{ "--i": Math.min(items.indexOf(item), 12) } as CSSProperties}>
                    {item.row}
                  </div>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        </section>
      )}
    </RemoveContext.Provider>
  );
}
