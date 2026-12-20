"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";

const EASE = [0.22, 1, 0.36, 1] as const;
const WORD: Variants = {
  enter: (dir: number) => ({ y: `${dir * 100}%`, opacity: 0 }),
  here: { y: "0%", opacity: 1, transition: { duration: 0.38, ease: EASE } },
  leave: (dir: number) => ({ y: `${dir * -100}%`, opacity: 0, transition: { duration: 0.26, ease: EASE } }),
};

/**
 * A word (or a count) that rolls to its next value like a counter, up when `order` grows and down
 * when it shrinks, while the room it takes eases to the new word's width. At rest the width is
 * the browser's own, so nothing is cut off if the font or the window changes.
 */
export function RollWord({ text, order = 0, color, className = "" }: { text: string; order?: number; color?: string; className?: string }) {
  const reduce = useReducedMotion();
  const [seen, setSeen] = useState({ text, order, dir: 1 });
  const dir = text === seen.text ? seen.dir : order < seen.order ? -1 : 1;
  if (text !== seen.text) setSeen({ text, order, dir });

  const box = useRef<HTMLSpanElement>(null);
  const width = useRef<number | null>(null);
  const easing = useRef<Animation | null>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const now = () => parseFloat(getComputedStyle(el).width);
    // Changed again before the last change was over: carry on from where it is
    const from = easing.current?.playState === "running" ? now() : width.current;
    easing.current?.cancel();
    const to = now();
    width.current = to;
    if (from === null || reduce || Math.abs(from - to) < 0.5) return;
    easing.current = el.animate([{ width: `${from}px` }, { width: `${to}px` }], { duration: 380, easing: `cubic-bezier(${EASE.join(",")})` });
  }, [text, reduce]);

  return (
    <span ref={box} className={`relative inline-block overflow-hidden whitespace-nowrap align-bottom ${className}`}>
      <AnimatePresence initial={false} custom={dir} mode="popLayout">
        <motion.span key={text} custom={dir} variants={WORD} initial="enter" animate="here" exit="leave" className="inline-block" style={{ color }}>
          {text}
        </motion.span>
      </AnimatePresence>
    </span>
  );
}
