"use client";

import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { AnimatePresence, motion, useReducedMotion, type Variants } from "motion/react";
import { ChevronDown, ChevronRight, Download, ExternalLink, FileSpreadsheet, FileText } from "lucide-react";
import { GoogleIcon } from "@/components/auth/GoogleIcon";
import { ProgressButton, type ProgressState } from "@/components/ui/ProgressButton";
import { EASE_OUT } from "./tabs";

const MENU_W = 312;
const SIDE_W = 264;
/** From the row to the side menu: the menu's own padding and border, then a small gap */
const GAP = 14;
/** The side menu waits this long once the pointer has left, so a hand that cuts the corner doesn't lose it */
const LINGER_MS = 220;

const MENU: Variants = {
  closed: { opacity: 0, scale: 0.96, y: -6, transition: { duration: 0.14, ease: "easeIn" } },
  open: { opacity: 1, scale: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT, staggerChildren: 0.04, delayChildren: 0.04 } },
};
/** The second menu slides down */
const SLIDE_DOWN: Variants = {
  closed: { opacity: 0, height: 0, transition: { duration: 0.14, ease: "easeIn" } },
  open: { opacity: 1, height: "auto", transition: { duration: 0.26, ease: EASE_OUT, staggerChildren: 0.05, delayChildren: 0.05 } },
};
const ROW: Variants = {
  closed: { opacity: 0, y: -4 },
  open: { opacity: 1, y: 0, transition: { duration: 0.2, ease: EASE_OUT } },
};

const CARD = "rounded-[12px] bg-surface border border-line shadow-[0_16px_48px_rgb(0_0_0/calc(0.55*var(--c-shade)))]"; // taste-skill-ignore: a menu, floating over the page
const ITEM = "w-full flex items-start gap-3 px-3 py-2.5 rounded-[8px] text-left outline-none focus-visible:ring-2 focus-visible:ring-ink transition-colors";
const PICKABLE = "hover:bg-field focus-visible:bg-field cursor-pointer";
const ICON = "w-[18px] h-[18px] mt-px shrink-0 text-soft";

function ItemText({ title, detail, muted = false }: { title: ReactNode; detail: string; muted?: boolean }) {
  return (
    <span className="min-w-0 flex-1">
      <span className={`flex items-center gap-2 text-[14px] leading-snug font-medium ${muted ? "text-muted" : "text-ink"}`}>{title}</span>
      <span className="mt-0.5 block text-[13px] leading-snug text-muted">{detail}</span>
    </span>
  );
}

interface DownloadMenuProps {
  /** Whichever file is being made, or was just made */
  state: ProgressState;
  disabled?: boolean;
  hasScripts: boolean;
  /** How many weeks the spreadsheet holds */
  weeks: number;
  onPdf: () => void;
  onExcel: () => void;
  /** Where a Google Sheet is made, in a new tab. Without it, that choice says "Coming soon". */
  sheetUrl?: string;
}

/**
 * One Download button for the plan: press it to pick a PDF or a spreadsheet. Pointing at the
 * spreadsheet slides a second menu down beside it, with Excel and Google Sheets. With no room there
 * (a phone), it opens under the row instead, on a tap. The button then shows the file being made.
 */
export function DownloadMenu({ state, disabled = false, hasScripts, weeks, onPdf, onExcel, sheetUrl }: DownloadMenuProps) {
  const reduce = useReducedMotion();
  const [open, setOpen] = useState(false);
  const [side, setSide] = useState<"left" | "right">("right");
  const [sheets, setSheets] = useState(false);
  /** Which side of the menu has room for the second one; null for neither */
  const [beside, setBeside] = useState<"left" | "right" | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const items = useRef<(HTMLElement | null)[]>([]);
  const choices = useRef<(HTMLElement | null)[]>([]);
  const pointing = useRef(false);
  const lingering = useRef(0);
  const focusTrigger = () => wrap.current?.querySelector("button")?.focus({ preventScroll: true });

  const place = () => {
    const button = wrap.current?.getBoundingClientRect();
    if (!button) return;
    const room = document.documentElement.clientWidth - 8;
    // On a phone the button sits at the left edge, so the menu hangs from that side
    const hangsRight = button.right - MENU_W >= 8;
    const left = hangsRight ? button.right - MENU_W : button.left;
    setSide(hangsRight ? "right" : "left");
    setBeside(left + MENU_W + GAP + SIDE_W <= room ? "right" : left - GAP - SIDE_W >= 8 ? "left" : null);
  };

  /** Out of the second menu and back to its row. False when that's not where they are. */
  const leaveSheets = () => {
    if (!choices.current.some((el) => el && el === document.activeElement)) return false;
    setSheets(false);
    items.current[1]?.focus({ preventScroll: true });
    return true;
  };

  useEffect(() => {
    if (!open) return;
    items.current[0]?.focus({ preventScroll: true });
    const onDown = (e: PointerEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || leaveSheets()) return;
      setOpen(false);
      focusTrigger();
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", place);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", place);
    };
  }, [open]);

  const toggle = () => {
    place();
    pointing.current = false;
    setSheets(false);
    setOpen((o) => !o);
  };

  const close = () => {
    setOpen(false);
    focusTrigger();
  };

  const enterSheets = () => {
    flushSync(() => setSheets(true));
    choices.current[0]?.focus({ preventScroll: true });
  };

  // Only a mouse can point at something without pressing it
  const pointAt = (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse") return;
    pointing.current = true;
    window.clearTimeout(lingering.current);
    setSheets(true);
  };
  const pointAway = (e: ReactPointerEvent) => {
    if (e.pointerType !== "mouse") return;
    pointing.current = false;
    lingering.current = window.setTimeout(() => leaveSheets() || setSheets(false), LINGER_MS);
  };

  const onMenuKey = (e: ReactKeyboardEvent) => {
    if (e.key === "Tab") return setOpen(false);
    const inSheets = choices.current.some((el) => el && el === document.activeElement);
    const list = inSheets ? choices.current : items.current;
    const at = list.findIndex((el) => el === document.activeElement);
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      if (inSheets) leaveSheets();
      else if (at === 1) enterSheets();
      else return;
      e.preventDefault();
      return;
    }
    const n = list.length;
    const next = e.key === "ArrowDown" ? (at + 1) % n : e.key === "ArrowUp" ? (at - 1 + n) % n : e.key === "Home" ? 0 : e.key === "End" ? n - 1 : -1;
    if (next < 0) return;
    e.preventDefault();
    list[next]?.focus();
  };

  const kinds = (
    <motion.div
      role="menu"
      aria-label="Excel or Google Sheets"
      variants={SLIDE_DOWN}
      initial={reduce ? false : "closed"}
      animate="open"
      exit={reduce ? undefined : "closed"}
      style={beside ? { width: SIDE_W } : undefined}
      className={`overflow-hidden ${beside ? CARD : ""}`}
    >
      <div className={beside ? "p-1.5" : "pl-[30px] p-0.5"}>
        <motion.button
          ref={(el) => {
            choices.current[0] = el;
          }}
          type="button"
          role="menuitem"
          variants={ROW}
          onClick={() => {
            close();
            onExcel();
          }}
          className={`${ITEM} ${PICKABLE}`}
        >
          <FileSpreadsheet className={ICON} aria-hidden="true" />
          <ItemText title="Excel" detail="Saves a file to your device" />
        </motion.button>
        {sheetUrl ? (
          <motion.a
            ref={(el) => {
              choices.current[1] = el;
            }}
            role="menuitem"
            href={sheetUrl}
            target="_blank"
            rel="noopener"
            variants={ROW}
            // The second click of a double click would make a second sheet
            onClick={(e) => (e.detail > 1 ? e.preventDefault() : close())}
            className={`${ITEM} ${PICKABLE}`}
          >
            <GoogleIcon className={ICON} />
            <ItemText title="Google Sheets" detail="Saves it to your Google Drive" />
            <ExternalLink className="w-3.5 h-3.5 mt-[3px] shrink-0 text-dim" aria-hidden="true" />
            <span className="sr-only">, opens in a new tab</span>
          </motion.a>
        ) : (
          <motion.div
            ref={(el) => {
              choices.current[1] = el;
            }}
            role="menuitem"
            aria-disabled="true"
            tabIndex={-1}
            variants={ROW}
            className={`${ITEM} cursor-default`}
          >
            <GoogleIcon className={`${ICON} opacity-60`} />
            <ItemText
              muted
              title={
                <>
                  Google Sheets
                  <span className="rounded-full bg-field border border-line px-2 py-px text-[12px] text-soft">Coming soon</span>
                </>
              }
              detail="It can open the Excel file too"
            />
          </motion.div>
        )}
      </div>
    </motion.div>
  );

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
            className={`absolute top-full mt-2 z-40 max-w-[calc(100vw-32px)] p-1.5 ${CARD} ${side === "right" ? "right-0" : "left-0"}`}
          >
            <motion.button
              ref={(el) => {
                items.current[0] = el;
              }}
              type="button"
              role="menuitem"
              variants={ROW}
              onClick={() => {
                close();
                onPdf();
              }}
              className={`${ITEM} ${PICKABLE}`}
            >
              <FileText className={ICON} aria-hidden="true" />
              <ItemText title="Download PDF" detail={hasScripts ? "Your plan, its scripts and the mind map" : "Your plan and the mind map"} />
            </motion.button>
            <motion.div role="none" variants={ROW} onPointerEnter={pointAt} onPointerLeave={pointAway} className="relative">
              <button
                ref={(el) => {
                  items.current[1] = el;
                }}
                type="button"
                role="menuitem"
                aria-haspopup="menu"
                aria-expanded={sheets}
                // A mouse has opened it by pointing at it, so its click only keeps it open
                onClick={(e) => (e.detail === 0 ? enterSheets() : setSheets((s) => pointing.current || !s))}
                className={`${ITEM} ${PICKABLE} ${sheets ? "bg-field" : ""}`}
              >
                <FileSpreadsheet className={ICON} aria-hidden="true" />
                <ItemText title="Excel or Google Sheets" detail={`What to do each day, ${weeks > 2 ? `all ${weeks} weeks` : weeks === 2 ? "both weeks" : "in a table"}`} />
                <ChevronRight
                  className={`w-4 h-4 mt-0.5 shrink-0 text-soft transition-transform duration-200 motion-reduce:transition-none ${beside ? "" : sheets ? "-rotate-90" : "rotate-90"}`}
                  aria-hidden="true"
                />
              </button>
              <AnimatePresence>
                {sheets &&
                  (beside ? (
                    // The gap is padding, so the pointer can cross it without leaving
                    <div key="beside" className={`absolute -top-[7px] ${beside === "right" ? "left-full pl-3.5" : "right-full pr-3.5"}`}>
                      {kinds}
                    </div>
                  ) : (
                    kinds
                  ))}
              </AnimatePresence>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
