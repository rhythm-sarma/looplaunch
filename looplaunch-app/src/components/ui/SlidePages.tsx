"use client";

import { useState, type ReactNode } from "react";
import { AnimatePresence, motion, type Variants } from "motion/react";
import { AnimatedHeight } from "./AnimatedHeight";

// The two pages travel side by side, a full page apart, so their words never cross
const TRAVEL = { type: "spring", visualDuration: 0.46, bounce: 0 } as const;
const PAGE: Variants = {
  enter: (dir: number) => ({ x: `${dir * 100}%`, opacity: 0 }),
  here: { x: "0%", opacity: 1, transition: { x: TRAVEL, opacity: { duration: 0.3, delay: 0.06 } } },
  leave: (dir: number) => ({ x: `${dir * -100}%`, opacity: 0, pointerEvents: "none", transition: { x: TRAVEL, opacity: { duration: 0.24 } } }),
};

/**
 * One page at a time, swapped the way a slider does: going on, the old page leaves to the left and
 * the new one follows it in from the right; going back, the other way. The room for it eases to the
 * new page's height. With reduced motion it only fades.
 */
export function SlidePages({ index, children }: { index: number; children: ReactNode }) {
  // Which way to go: from the page before this one
  const [seen, setSeen] = useState({ index, dir: 1 });
  if (index !== seen.index) setSeen({ index, dir: index > seen.index ? 1 : -1 });
  const dir = index === seen.index ? seen.dir : index > seen.index ? 1 : -1;

  return (
    // flow-root holds AnimatedHeight's margins in; the clip keeps a page on its way out inside the card
    <div className="flow-root overflow-clip">
      <AnimatedHeight>
        <div className="relative">
          <AnimatePresence initial={false} custom={dir} mode="popLayout">
            <motion.div key={index} data-page={index} custom={dir} variants={PAGE} initial="enter" animate="here" exit="leave">
              {children}
            </motion.div>
          </AnimatePresence>
        </div>
      </AnimatedHeight>
    </div>
  );
}
