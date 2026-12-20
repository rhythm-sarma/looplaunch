"use client";

import { useState } from "react";
import { motion } from "motion/react";

/** An on/off switch whose knob stretches while it's pressed and squashes as it lands. */
export function SquashSwitch({ checked, onChange, label }: { checked: boolean; onChange: (on: boolean) => void; label: string }) {
  // The knob only travels once it's been pressed: a switch that has just appeared shows where it is
  const [pressed, setPressed] = useState(false);
  return (
    <motion.button
      type="button"
      role="switch"
      aria-checked={checked}
      onClick={() => {
        setPressed(true);
        onChange(!checked);
      }}
      initial={false}
      whileTap="pressed"
      animate={checked ? "on" : "off"}
      className="group inline-flex items-center gap-2.5 min-h-9 text-[14px] text-body hover:text-ink transition-colors cursor-pointer touch-manipulation rounded-[6px] outline-none focus-visible:ring-2 focus-visible:ring-ink"
    >
      {label}
      <span className={`relative block w-9 h-[22px] rounded-full transition-colors duration-200 ${checked ? "bg-green-line" : "bg-line-hover"}`} aria-hidden="true">
        {/* Anchored to the side it's on, so the press stretches it towards the other one */}
        <motion.span
          key={checked ? "on" : "off"}
          className={`absolute top-[3px] h-4 rounded-full bg-white ${checked ? "right-[3px]" : "left-[3px]"}`}
          initial={pressed ? { x: checked ? -14 : 14, width: 22, scaleY: 0.82 } : false}
          variants={{ on: { x: 0, width: 16, scaleY: 1 }, off: { x: 0, width: 16, scaleY: 1 }, pressed: { x: 0, width: 21, scaleY: 0.92 } }}
          transition={{ type: "spring", stiffness: 520, damping: 24 }}
        />
      </span>
    </motion.button>
  );
}
