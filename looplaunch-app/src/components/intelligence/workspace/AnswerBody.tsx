"use client";

import { useId, useState } from "react";
import { motion } from "motion/react";
import { Lightbulb, PencilLine, type LucideIcon } from "lucide-react";
import { readAnswerScripts, type AnswerScript, type AnswerScriptPart } from "@/lib/intelligence/answer-scripts";
import { SlidePages } from "@/components/ui/SlidePages";
import { MarkdownContent, renderInline, useTyped } from "../MarkdownContent";
import { display } from "./display-font";
import { MARK, SCRIPT_PART, TINT, type Tone } from "./plan-look";
import { SLIDE } from "./tabs";

/** One of Loopy's answers. Scripts inside it are laid out part by part; the rest reads as text. */
export function AnswerBody({ content, animate }: { content: string; animate: boolean }) {
  const typed = useTyped(content, animate);
  const typing = typed.length < content.length;
  const found = readAnswerScripts(typed, typing);
  if (!found) return <MarkdownContent content={typed} tone="answer" className="max-w-[76ch]" />;
  return (
    <div className="@container space-y-5">
      {found.before && <MarkdownContent content={found.before} tone="answer" className="max-w-[76ch]" />}
      <Scripts scripts={found.scripts} typing={typing} />
      {found.after && <MarkdownContent content={found.after} tone="answer" className="max-w-[76ch]" />}
    </div>
  );
}

/** The scripts in one card, one at a time, picked from a strip the way the week's days are. */
function Scripts({ scripts, typing }: { scripts: AnswerScript[]; typing: boolean }) {
  const id = useId();
  const [picked, setPicked] = useState<number | null>(null);
  // While Loopy types, the script being written; then the first, until another is picked
  const shown = picked !== null && picked < scripts.length ? picked : typing ? scripts.length - 1 : 0;
  const script = scripts[shown];
  return (
    <div className="rounded-[8px] bg-raised">
      {scripts.length > 1 && (
        <ol aria-label="The scripts" className="p-1.5 grid gap-1 border-b border-line" style={{ gridTemplateColumns: `repeat(${Math.min(scripts.length, 5)}, minmax(0, 1fr))` }}>
          {scripts.map((s, i) => (
            <li key={`${s.name}-${i}`}>
              <button
                type="button"
                onClick={() => setPicked(i)}
                aria-pressed={i === shown}
                className={`relative w-full h-full min-h-11 rounded-[8px] px-2 py-2.5 @lg:px-3 text-center @lg:text-left cursor-pointer touch-manipulation transition-colors duration-200 active:scale-[0.98] outline-none focus-visible:ring-2 focus-visible:ring-ink ${i === shown ? "" : "hover:bg-hover"}`}
              >
                {i === shown && <motion.span layoutId={`${id}-script`} transition={SLIDE} className="absolute inset-0" style={{ background: TINT.purple, borderRadius: 8 }} aria-hidden="true" />}
                <span className="relative z-[1] block text-[14px] font-semibold transition-colors duration-300" style={{ color: i === shown ? MARK.purple : "var(--c-soft)" }}>
                  {s.name || s.title}
                </span>
                {s.name && s.title && <span className="relative z-[1] hidden @lg:block mt-0.5 text-[13px] leading-[1.35] text-body">{s.title}</span>}
              </button>
            </li>
          ))}
        </ol>
      )}
      <SlidePages index={shown}>
          <div className="p-3 @lg:p-4">
            <h4 className={`${display} px-3 @lg:px-4 pt-2 pb-1 text-[18px] @lg:text-[20px] leading-[1.25] font-semibold text-ink text-balance`}>
              {script.title ? renderInline(script.title) : script.name}
            </h4>
            <dl className="mt-2 space-y-1">
              {script.parts.map((part, i) => (
                <Part key={`${part.label}-${i}`} part={part} />
              ))}
            </dl>
            {script.note && <MarkdownContent content={script.note} tone="answer" className="px-3 @lg:px-4 pt-3" />}
          </div>
      </SlidePages>
    </div>
  );
}

// What each part is for, in the colours every script uses (plan-look.ts SCRIPT_PART)
const PARTS: [RegExp, LucideIcon, Tone?][] = [
  [/opening|hook/i, SCRIPT_PART.opening.Icon, SCRIPT_PART.opening.tone],
  [/on-?\s?screen text|caption|overlay/i, SCRIPT_PART.screen.Icon],
  [/\bsay\b|voice|audio|dialogue/i, SCRIPT_PART.say.Icon, SCRIPT_PART.say.tone],
  [/call to action|\bcta\b/i, SCRIPT_PART.cta.Icon, SCRIPT_PART.cta.tone],
  [/film|b-?roll|visual|shots?\b/i, SCRIPT_PART.film.Icon],
  [/idea|concept|angle/i, Lightbulb],
];

function Part({ part }: { part: AnswerScriptPart }) {
  const [, Icon, tone] = PARTS.find(([words]) => words.test(part.label)) ?? [null, PencilLine, undefined];
  return (
    <div className={`rounded-[8px] px-3 @lg:px-4 py-3 grid gap-1 @lg:grid-cols-[136px_minmax(0,1fr)] @lg:gap-4 ${tone ? "!my-2" : ""}`} style={tone ? { background: TINT[tone] } : undefined}>
      <dt className={`flex items-start gap-2 text-[14px] leading-[1.6] font-semibold ${tone ? "" : "text-soft"}`} style={tone ? { color: MARK[tone] } : undefined}>
        <Icon className="w-4 h-4 mt-[3px] shrink-0" aria-hidden="true" />
        {/* "(0-3s)" stays in one piece */}
        <span className="min-w-0">
          {part.label.split(/(\([^)]*\))/).map((bit, i) => (bit.startsWith("(") ? <span key={i} className="whitespace-nowrap">{bit}</span> : bit))}
        </span>
      </dt>
      <dd className={`min-w-0 text-[15px] leading-[1.65] text-pretty [overflow-wrap:anywhere] ${tone ? "text-ink" : "text-body"}`}>
        {part.text && <p>{renderInline(part.text)}</p>}
        {part.items.length > 0 && (
          <ul className={`space-y-1 ${part.text ? "mt-1.5" : ""}`}>
            {part.items.map((item, i) => (
              <li key={i}>{renderInline(item)}</li>
            ))}
          </ul>
        )}
      </dd>
    </div>
  );
}
