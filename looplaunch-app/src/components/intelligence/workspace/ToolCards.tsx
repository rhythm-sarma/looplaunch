"use client";

import { useState, type ReactNode } from "react";
import { motion, useReducedMotion } from "motion/react";
import { ArrowUpRight } from "lucide-react";
import { hourName, inBestWindow } from "@/lib/intelligence/content-preview";
import type { ContentPreview, ContentTool } from "@/lib/intelligence/types";
import { display, sectionTitle } from "./display-font";
import { BAR, fade, LINE, MARK, TINT, TOOL, TOOLS } from "./plan-look";
import { EASE_OUT, rise } from "./tabs";

/** Where a card was pressed, so the window can grow out of it. */
export type Origin = { x: number; y: number };
export const originOf = (el: HTMLElement): Origin => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** Before the first look-up (an older analysis): what each card will hold. */
const WILL_SHOW: Record<ContentTool, string> = {
  time: "The hours and months your buyers search most.",
  videos: "Videos already getting views in your market.",
  news: "This month's stories, with a post idea for each.",
  keywords: "Phrases buyers type, ready for captions and hashtags.",
};

/**
 * "More for your posts": four tools, each in its own colour with a first look at what's inside, so
 * they can be told apart at a glance. The same colour carries on in the window a card opens.
 */
export function ToolCards({ preview, onOpen }: { preview?: ContentPreview; onOpen: (tool: ContentTool, origin: Origin) => void }) {
  return (
    <motion.section {...rise(2)} aria-labelledby="tools-title" className="mt-10 @2xl:mt-12">
      <h2 id="tools-title" className={sectionTitle}>
        More for your posts
      </h2>
      <p className="mt-1 text-[15px] leading-relaxed text-soft">
        {preview ? <>From Google searches for &ldquo;{preview.term}&rdquo;.</> : "From Google searches about your market. The first one you open takes about 15 seconds."}
      </p>
      <div className="mt-4 grid gap-3 @2xl:grid-cols-2">
        {TOOLS.map((tool) => {
          const { Icon, tone, title } = TOOL[tool];
          return (
            <button
              key={tool}
              type="button"
              onClick={(e) => onOpen(tool, originOf(e.currentTarget))}
              className="group flex flex-col rounded-[12px] p-5 text-left cursor-pointer touch-manipulation border border-transparent hover:border-[var(--line)] active:scale-[0.985] transition-[border-color,scale] duration-200 outline-none focus-visible:ring-2 focus-visible:ring-ink"
              style={{ background: TINT[tone], "--line": fade(LINE[tone], 60) } as React.CSSProperties}
            >
              <span className="flex items-center gap-2.5 text-[16px] font-semibold" style={{ color: MARK[tone] }}>
                <Icon className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
                <span className="min-w-0">{title}</span>
                <ArrowUpRight className="ml-auto w-[18px] h-[18px] shrink-0 opacity-70 transition-[opacity,translate] duration-200 group-hover:opacity-100 group-hover:translate-x-[2px] group-hover:-translate-y-[2px]" aria-hidden="true" />
              </span>
              <span className={`flex-1 flex flex-col justify-end ${preview ? "mt-4 min-h-[92px]" : "mt-2"}`}>
                {(preview && looks[tool](preview)) || <span className="mb-auto text-[15px] leading-relaxed text-body text-pretty">{WILL_SHOW[tool]}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </motion.section>
  );
}

// ─── A first look inside each ───

const looks: Record<ContentTool, (p: ContentPreview) => ReactNode> = {
  time: (p) => p.time && <TimeLook time={p.time} />,
  videos: (p) => p.videos.count > 0 && <VideosLook videos={p.videos} />,
  news: (p) =>
    p.news && (
      <>
        <span className={`${display} mb-auto text-[18px] leading-[1.35] font-semibold text-ink text-pretty line-clamp-3`}>{p.news.title}</span>
        <span className="mt-2 text-[14px] text-soft">{[p.news.source, p.news.count > 1 ? `and ${p.news.count - 1} more this month` : ""].filter(Boolean).join(", ")}</span>
      </>
    ),
  keywords: (p) =>
    p.keywords.count > 0 && (
      <>
        <span className="mb-auto flex flex-wrap gap-1.5">
          {p.keywords.top.map((k) => (
            <span key={k} className="max-w-full truncate rounded-full px-3 py-1 text-[14px] text-ink" style={{ background: fade(LINE.green, 25) }}>
              {k}
            </span>
          ))}
        </span>
        {p.keywords.count > p.keywords.top.length && <span className="mt-2 text-[14px] text-soft">and {p.keywords.count - p.keywords.top.length} more, with captions</span>}
      </>
    ),
};

function TimeLook({ time }: { time: NonNullable<ContentPreview["time"]> }) {
  const reduce = useReducedMotion();
  const byHour = time.window && time.hours?.length === 24;
  const bars = byHour
    ? time.hours!.map((value, h) => ({ key: `${h}`, value, best: inBestWindow(h, time.window) }))
    : time.months.map((m, i) => ({ key: `${m.label}-${i}`, value: m.value, best: time.peakMonths.includes(m.label) }));
  const top = Math.max(...bars.map((b) => b.value), 1);
  return (
    <span className="flex-1 flex items-end justify-between gap-5">
      <span className="min-w-0">
        <span className={`${display} block text-[22px] leading-[1.2] font-semibold text-ink`}>
          {byHour ? (
            <>
              <span className="whitespace-nowrap">{hourName(time.window!.start)} to</span> <span className="whitespace-nowrap">{hourName(time.window!.end)}</span>
            </>
          ) : (
            time.peakMonths.join(" and ")
          )}
        </span>
        <span className="block mt-1 text-[14px] text-soft">{byHour ? "Your buyers' busiest hours" : "Your buyers' busiest months"}</span>
      </span>
      {/* The shape of the day (or the year), the best part lit. As tall as the card has room for. */}
      <span className="relative self-stretch w-[46%] max-w-[220px] min-h-[72px] shrink-0" aria-hidden="true">
        <span className="absolute inset-0 flex items-end gap-[2px]">
        {bars.map((b, i) => (
          <motion.span
            key={b.key}
            className="flex-1 rounded-t-[2px] origin-bottom"
            style={{ height: `${Math.max(6, (b.value / top) * 100)}%`, background: b.best ? BAR : "var(--c-purple-rest)" }}
            initial={reduce ? false : { scaleY: 0 }}
            animate={{ scaleY: 1 }}
            transition={{ duration: 0.45, ease: EASE_OUT, delay: 0.25 + i * 0.012 }}
          />
        ))}
        </span>
      </span>
    </span>
  );
}

function VideosLook({ videos }: { videos: ContentPreview["videos"] }) {
  return (
    <>
      {videos.thumbnails.length > 0 && (
        <span className="grid grid-cols-3 gap-2">
          {videos.thumbnails.map((src) => (
            <Thumb key={src} src={src} />
          ))}
        </span>
      )}
      <span className="mt-2 text-[14px] text-soft">{videos.count === 1 ? "1 video" : `${videos.count} videos`} your market is watching now</span>
    </>
  );
}

/** Its space is held by a block of the card's colour, and the picture fades in over it. */
function Thumb({ src }: { src: string }) {
  const [state, setState] = useState<"loading" | "ready" | "failed">("loading");
  return (
    <span className="relative block aspect-video rounded-[6px] overflow-hidden bg-red-line/7">
      {state !== "failed" && (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          // A saved picture can be there before React is listening
          ref={(el) => {
            if (el?.complete && el.naturalWidth > 0) setState("ready");
          }}
          onLoad={() => setState("ready")}
          onError={() => setState("failed")}
          className={`w-full h-full object-cover transition-opacity duration-500 ${state === "ready" ? "opacity-100" : "opacity-0"}`}
        />
      )}
    </span>
  );
}
