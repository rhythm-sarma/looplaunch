"use client";

/**
 * Shown while Loopy writes something. Silent at first; when the answer takes far longer than
 * usual, it says why, so a long wait doesn't look like a broken page.
 */

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { EASE_OUT } from "./tabs";

const SLOW_AFTER_MS = 20_000;

export function SlowNote({ className = "" }: { className?: string }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const t = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(t);
  }, []);

  return (
    <div role="status" className={className}>
      <AnimatePresence>
        {slow && (
          <motion.p
            initial={{ opacity: 0, y: 4 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3, ease: EASE_OUT }}
            className="text-[14px] leading-relaxed text-soft max-w-[52ch]"
          >
            Google&apos;s AI is very busy right now, so this can take a few minutes. Keep this page open and it will appear here.
          </motion.p>
        )}
      </AnimatePresence>
    </div>
  );
}
