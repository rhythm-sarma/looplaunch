"use client";

import { useId, useRef, useState } from "react";
import { motion } from "motion/react";
import { Search, X } from "lucide-react";

interface SearchExpandProps {
  /** What it searches ("Find in the map"): the button's name and the field's placeholder */
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Enter: go to the next result */
  onNext?: () => void;
  /** Beside the field while something's typed: "2 of 5" */
  result?: string;
  width?: number;
}

/** A search button that opens into its field where it stands, and folds back when it's left empty. */
export function SearchExpand({ label, value, onChange, onNext, result, width = 232 }: SearchExpandProps) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  const close = (refocus: boolean) => {
    onChange("");
    setOpen(false);
    if (refocus) button.current?.focus();
  };

  return (
    <motion.div
      role="search"
      className="relative h-9 flex items-center rounded-[8px] border border-line bg-surface overflow-hidden focus-within:border-faint transition-colors"
      initial={false}
      animate={{ width: open ? width : 38 }}
      transition={{ type: "spring", stiffness: 420, damping: 34 }}
    >
      <button
        ref={button}
        type="button"
        onClick={() => {
          setOpen(true);
          // The field is always there (so a phone's keyboard opens on this tap), only hidden while closed
          input.current?.focus();
        }}
        aria-label={label}
        aria-expanded={open}
        aria-controls={id}
        title={open ? undefined : label}
        className="w-9 h-full shrink-0 flex items-center justify-center text-muted hover:text-ink transition-colors cursor-pointer outline-none focus-visible:text-ink focus-visible:bg-field"
      >
        <Search className="w-4 h-4" aria-hidden="true" />
      </button>
      <input
        ref={input}
        id={id}
        type="text"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        spellCheck={false}
        value={value}
        tabIndex={open ? 0 : -1}
        aria-hidden={!open}
        aria-label={label}
        placeholder={`${label}…`}
        onChange={(e) => onChange(e.target.value)}
        onFocus={() => setOpen(true)}
        onBlur={(e) => {
          if (!value && !e.currentTarget.parentElement?.contains(e.relatedTarget)) setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            onNext?.();
          } else if (e.key === "Escape") {
            e.stopPropagation();
            close(true);
          }
        }}
        className={`min-w-0 flex-1 h-full bg-transparent text-[14px] pointer-coarse:text-[16px] text-ink placeholder:text-muted outline-none transition-opacity duration-200 ${open ? "opacity-100" : "opacity-0"}`}
      />
      {open && result && (
        <span className="shrink-0 pl-2 text-[12px] text-soft tabular-nums" aria-live="polite">
          {result}
        </span>
      )}
      {open && value && (
        <button
          type="button"
          onClick={() => {
            onChange("");
            input.current?.focus();
          }}
          aria-label="Clear"
          className="w-8 h-full shrink-0 flex items-center justify-center text-muted hover:text-ink transition-colors cursor-pointer outline-none focus-visible:bg-field focus-visible:text-ink"
        >
          <X className="w-4 h-4" aria-hidden="true" />
        </button>
      )}
    </motion.div>
  );
}
