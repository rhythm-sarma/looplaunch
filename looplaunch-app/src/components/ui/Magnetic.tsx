"use client";

import { useRef, type ReactNode } from "react";
import { motion, useReducedMotion, useSpring } from "motion/react";

const SPRING = { stiffness: 260, damping: 18, mass: 0.5 };

/**
 * Leans its button a few pixels towards a mouse that's over it, and springs back when it leaves.
 * For a screen's one main button. Touch and reduced motion: it stays still.
 */
export function Magnetic({ children, reach = 6, className = "" }: { children: ReactNode; reach?: number; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const reduce = useReducedMotion();
  const x = useSpring(0, SPRING);
  const y = useSpring(0, SPRING);
  const rest = () => {
    x.set(0);
    y.set(0);
  };
  return (
    <span
      ref={ref}
      className={`inline-flex ${className}`}
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== "mouse" || !ref.current) return;
        // Measured on the wrapper, which doesn't move, so the pull can't chase itself
        const box = ref.current.getBoundingClientRect();
        x.set(((e.clientX - box.left) / box.width - 0.5) * 2 * reach);
        y.set(((e.clientY - box.top) / box.height - 0.5) * 2 * (reach * 0.6));
      }}
      onPointerLeave={rest}
      onPointerCancel={rest}
    >
      <motion.span className="inline-flex max-w-full" style={{ x, y }}>
        {children}
      </motion.span>
    </span>
  );
}
