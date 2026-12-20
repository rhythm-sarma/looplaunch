"use client";

import { useEffect, type ReactNode } from "react";
import { animate, motion, useMotionValue, useReducedMotion } from "motion/react";
import { MiniTick } from "./MiniTick";
import { PRIMARY_INLINE, SECONDARY_INLINE } from "./fields";

export type ProgressState = "idle" | "busy" | "done";

interface ProgressButtonProps {
  state: ProgressState;
  label: string;
  busyLabel: string;
  doneLabel: string;
  icon?: ReactNode;
  /** After the label, like the arrow of a menu */
  trailing?: ReactNode;
  /** Set when the button opens a menu: whether it's open */
  menuOpen?: boolean;
  onClick: () => void;
  /** About how long it usually takes. The fill slows down as it nears the end and only completes when it's really done. */
  seconds: number;
  primary?: boolean;
  disabled?: boolean;
  className?: string;
}

/**
 * A button that becomes its own progress bar while its job runs, then a tick. The button keeps one
 * width all the way through, so nothing beside it moves.
 */
export function ProgressButton({ state, label, busyLabel, doneLabel, icon, trailing, menuOpen, onClick, seconds, primary = false, disabled = false, className = "" }: ProgressButtonProps) {
  const reduce = useReducedMotion();
  const fill = useMotionValue(0);
  const busy = state === "busy";

  useEffect(() => {
    if (state === "idle") {
      fill.set(0);
      return;
    }
    const run =
      state === "done"
        ? animate(fill, 1, { duration: 0.3, ease: "easeOut" })
        : // Most of the way in the usual time, then ever slower: it never says finished before it is
          animate(fill, [0.04, 0.72, 0.93], { duration: seconds * 4, times: [0, 0.25, 1], ease: ["easeOut", "easeOut"] });
    return () => run.stop();
  }, [state, seconds, fill]);

  const layer = (shown: boolean) => `col-start-1 row-start-1 inline-flex items-center justify-center gap-2 transition-opacity duration-200 ${shown ? "opacity-100" : "opacity-0"}`;

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || state !== "idle"}
      aria-busy={busy}
      aria-haspopup={menuOpen === undefined ? undefined : "menu"}
      aria-expanded={menuOpen}
      className={`group relative overflow-hidden ${primary ? PRIMARY_INLINE : SECONDARY_INLINE} disabled:opacity-100 ${busy ? "disabled:cursor-progress" : "disabled:cursor-default"} ${className}`}
      // While it works it's the dark track its fill runs along, whichever button it was
      style={state === "idle" ? undefined : { background: "var(--c-field)", color: "var(--c-ink)" }}
    >
      {state !== "idle" && (
        <motion.span
          aria-hidden="true"
          className="absolute inset-0 origin-left"
          style={{ scaleX: reduce && busy ? 1 : fill, background: "var(--c-green-fill)", opacity: reduce && busy ? 0.5 : 1 }}
        />
      )}
      <span className="relative grid">
        <span className={layer(state === "idle")} aria-hidden={state !== "idle"}>
          {icon}
          {label}
          {trailing}
        </span>
        <span className={layer(busy)} aria-hidden={!busy}>
          {busyLabel}
        </span>
        <span className={layer(state === "done")} aria-hidden={state !== "done"}>
          {state === "done" && <MiniTick size={16} />}
          {doneLabel}
        </span>
      </span>
    </button>
  );
}
