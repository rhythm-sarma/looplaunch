"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { ChevronDown, Download, FileSpreadsheet, FileText, type LucideIcon } from "lucide-react";
import { ProgressButton, type ProgressState } from "@/components/ui/ProgressButton";
import { EASE_OUT } from "./tabs";

const MENU_W = 312;

const MENU: Variants = {
  closed: { opacity: 0, scale: 0.96, y: -6, transition: { duration: 0.14, ease: "easeIn" } },
  open: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT, staggerChildren: 0.04, delayChildren: 0.04 } },
};
const ROW: Variants = {
  closed: { opacity: 0, y: -4 },
  open: { opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } },
};

interface DownloadMenuProps {
  /** Whichever file is being made, or was just made */
  state: ProgressState;
  disabled?: boolean;
  hasScripts: boolean;
  /** How many weeks the spreadsheet holds */
  weeks: number;
  onPdf: () => void;
  onExcel: () => void;
}

/** One Download button for the plan: press it to pick a PDF or a spreadsheet. The button then shows the file being made. */
export function DownloadMenu({ state, disabled = false, hasScripts, weeks, onPdf, onExcel }: DownloadMenuProps) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<"left" | "right">("right");
  const wrap = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const focusTrigger = () => wrap.current?.querySelector("button")?.focus({ preventScroll: true });

  useEffect(() => {
    if (!open) return;
    items.current[0]?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setOpen(false);
      focusTrigger();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const toggle = () => {
    // On a phone the button sits at the left edge, so the menu hangs from that side
    const right = wrap.current?.getBoundingClientRect().right ?? 0;
    setSide(right - MENU_W >= 8 ? "right" : "left");
    setOpen((o) => !o);
  };

  const onMenuKey = (e: ReactKeyboardEvent) => {
    if (e.key === "Tab") setOpen(false);
    const at = items.current.findIndex((el) => el === document.activeElement);
    const n = items.current.length;
    const next = e.key === "ArrowDown" ? (at + 1) % n : e.key === "ArrowUp" ? (at - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    items.current[next]?.focus();
  };

  const files: { Icon: LucideIcon; title: string; detail: string; onPick: () => void }[] = [
    { Icon: FileText, title: "Download PDF", detail: hasScripts ? "Your plan, its scripts and the mind map" : "Your plan and the mind map", onPick: onPdf },
    {
      Icon: FileSpreadsheet,
      title: "Download Excel or Google Sheets",
      detail: weeks > 1 ? `What to do each day, all ${weeks} weeks in one file` : "What to do each day, in one file",
      onPick: onExcel,
    },
  ];

  return (
    <div ref={wrap} className="relative">
      <ProgressButton
        state={state}
        label="Download"
        busyLabel="Making it…"
        doneLabel="Downloaded"
        icon={<Download className="w-4 h-4 text-soft transition-transform duration-200 group-hover:translate-y-[2px]" aria-hidden="true" />}
        trailing={<ChevronDown className={`w-4 h-4 -mr-1 text-soft transition-transform duration-200 motion-reduce:transition-none ${open ? "rotate-180" : ""}`} aria-hidden="true" />}
        menuOpen={open}
        onClick={toggle}
        seconds={2}
        disabled={disabled}
      />
      <AnimatePresence>
        {open && (
          <motion.div
            role="menu"
            aria-label="Download"
            onKeyDown={onMenuKey}
            variants={MENU}
            initial={reduce ? false : "closed"}
            animate="open"
            exit={reduce ? undefined : "closed"}
            style={{ width: MENU_W, transformOrigin: `top ${side}` }}
            className={`absolute top-full mt-2 z-40 max-w-[calc(100vw-32px)] p-1.5 rounded-[12px] bg-surface border border-line shadow-[0_16px_48px_rgb(0_0_0/calc(0.55*var(--c-shade)))] ${side === "right" ? "right-0" : "left-0"}`}
          >
            {files.map(({ Icon, title, detail, onPick }, i) => (
              <motion.button
                key={title}
                ref={(el) => {
                  items.current[i] = el;
                }}
                type="button"
                role="menuitem"
                variants={ROW}
                onClick={() => {
                  setOpen(false);
                  focusTrigger();
                  onPick();
                }}
                className="w-full flex items-start gap-3 px-3 py-2.5 rounded-[8px] text-left hover:bg-field focus-visible:bg-field outline-none focus-visible:ring-2 focus-visible:ring-ink cursor-pointer transition-colors"
              >
                <Icon className="w-[18px] h-[18px] mt-px shrink-0 text-soft" aria-hidden="true" />
                <span className="min-w-0">
                  <span className="block text-[14px] leading-snug font-medium text-ink">{title}</span>
                  <span className="mt-0.5 block text-[13px] leading-snug text-muted">{detail}</span>
                </span>
              </motion.button>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
