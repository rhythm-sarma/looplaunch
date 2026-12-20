"use client";

import { useId } from "react";
import { motion, useReducedMotion } from "motion/react";

const HEART = "M50 91C22 70 5 53 5 31.5 5 16.5 16.4 6 29.4 6c8.6 0 16 4.6 20.6 11.9C54.6 10.6 62 6 70.6 6 83.6 6 95 16.5 95 31.5 95 53 78 70 50 91Z";
/** Two waves wide, so it can slide by one and look endless */
const WAVE = "M0 0C12.5 -5 37.5 5 50 0S87.5 -5 100 0 137.5 5 150 0 187.5 -5 200 0V120H0Z";
/** Where the liquid's surface sits: just under the heart when empty, just over it when full */
const levelOf = (score: number) => 92 - Math.max(0, Math.min(100, score)) * 0.9;

/** A score out of 100 as a heart that fills with liquid. The surface rocks a few times, then settles. */
export function LiquidHeart({ score, color, shade, size = 132 }: { score: number; color: string; shade: string; size?: number }) {
  const id = useId();
  const reduce = useReducedMotion();
  return (
    <svg viewBox="0 0 100 96" width={size} height={size * 0.96} aria-hidden="true" className="shrink-0">
      <clipPath id={id}>
        <path d={HEART} />
      </clipPath>
      <path d={HEART} fill={shade} />
      <g clipPath={`url(#${CSS_SAFE(id)})`}>
        <motion.g initial={reduce ? false : { y: 98 }} animate={{ y: levelOf(score) }} transition={{ type: "spring", duration: 1.6, bounce: 0.28, delay: 0.15 }}>
          <path d={WAVE} fill={color} opacity={0.45} className={reduce ? undefined : "ll-wave"} style={{ animationDirection: "reverse", translate: "0 -2px" }} />
          <path d={WAVE} fill={color} className={reduce ? undefined : "ll-wave"} />
        </motion.g>
      </g>
    </svg>
  );
}

/** useId's characters are safe in url(#…) except where a browser wants them escaped */
const CSS_SAFE = (id: string) => id.replace(/([^\w-])/g, "\\$1");
