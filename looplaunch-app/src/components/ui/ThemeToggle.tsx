"use client";

import { useId, useSyncExternalStore } from "react";
import { Tip } from "./Tip";
import { getTheme, subscribeTheme, switchTheme, type Theme } from "@/lib/theme";

/** Eight rays around the sun, each drawn at the top and turned into place */
const RAYS = [0, 45, 90, 135, 180, 225, 270, 315];

/**
 * Light or dark, in the top bar. It shows the one you're in: a moon that turns into a sun and back
 * (globals.css .ll-theme-icon), while the new colours open out from it across the page.
 */
export function ThemeToggle({ className = "" }: { className?: string }) {
  const mask = useId();
  const theme = useSyncExternalStore<Theme>(subscribeTheme, getTheme, () => "dark");
  const label = theme === "light" ? "Switch to dark mode" : "Switch to light mode";

  return (
    <Tip label={label} side="bottom">
      <button
        type="button"
        aria-label={label}
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          switchTheme({ x: r.x + r.width / 2, y: r.y + r.height / 2 });
        }}
        className={`w-9 h-9 shrink-0 rounded-full flex items-center justify-center text-soft hover:text-ink hover:bg-field active:scale-90 transition-[color,background-color,scale] duration-200 cursor-pointer touch-manipulation outline-none focus-visible:ring-2 focus-visible:ring-ink ${className}`}
      >
        <svg viewBox="0 0 24 24" className="ll-theme-icon w-5 h-5" fill="none" aria-hidden="true">
          <mask id={mask}>
            <rect width="24" height="24" fill="white" />
            <circle className="bite" cx="17.2" cy="7.2" r="7" fill="black" />
          </mask>
          <circle className="disc" cx="12" cy="12" r="9" fill="currentColor" mask={`url(#${mask})`} />
          <g className="rays" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
            {RAYS.map((deg, i) => (
              <g key={deg} transform={`rotate(${deg} 12 12)`}>
                <path d="M12 1.8v2" style={{ "--i": i } as React.CSSProperties} />
              </g>
            ))}
          </g>
        </svg>
      </button>
    </Tip>
  );
}
