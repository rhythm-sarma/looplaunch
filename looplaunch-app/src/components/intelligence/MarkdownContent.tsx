"use client";

import React, { useEffect, useState, useMemo } from "react";
import { display } from "./workspace/display-font";
import { MARK } from "./workspace/plan-look";

interface MarkdownContentProps {
  content: string;
  className?: string;
  animate?: boolean;
  /** "answer": Loopy's chat answers, with a brighter first line, rounder headings and coloured step numbers */
  tone?: "plain" | "answer";
}

/**
 * Format inline text styles: bold, inline code, and clean plain text (no decorative italics).
 */
export function renderInline(text: string): React.ReactNode[] {
  // Regex to match **bold**, *emphasis*, `code`
  const regex = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  const parts = text.split(regex);

  return parts.map((part, i) => {
    if (part.startsWith("**") && part.endsWith("**")) {
      const inner = part.slice(2, -2);
      // Bold reads well on short labels ("Day 1:"), but whole bolded sentences shout.
      if (inner.length > 48) {
        return (
          <span key={i} className="text-ink">
            {inner}
          </span>
        );
      }
      return (
        <strong key={i} className="font-semibold text-ink">
          {inner}
        </strong>
      );
    }
    // Clean emphasis without decorative italic slant per design system
    if (part.startsWith("*") && part.endsWith("*")) {
      return (
        <span key={i} className="text-ink">
          {part.slice(1, -1)}
        </span>
      );
    }
    if (part.startsWith("`") && part.endsWith("`")) {
      return (
        <code
          key={i}
          className="font-mono text-[12px] bg-raised text-ink px-1.5 py-0.5 rounded border border-line"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <span key={i}>{part}</span>;
  });
}

const LIST_LINE = /^\s*(?:[-*•]|\d+\.)\s+/;

/** A block whose lines mix list items and plain text, cut into runs of each, in order. */
function splitListRuns(block: string): string[] {
  const lines = block.split("\n").filter((l) => l.trim());
  if (lines.length < 2) return [block];
  const runs: string[][] = [];
  let wasList: boolean | null = null;
  for (const line of lines) {
    const isList = LIST_LINE.test(line);
    if (isList !== wasList) runs.push([]);
    runs[runs.length - 1].push(line);
    wasList = isList;
  }
  return runs.map((r) => r.join("\n"));
}

/** The part of a new answer typed out so far; all of it when it isn't new. */
export function useTyped(content: string, animate: boolean): string {
  const [displayedLength, setDisplayedLength] = useState<number>(
    animate ? 0 : content.length
  );

  useEffect(() => {
    if (!animate) return;
    const totalChars = content.length;
    let current = 0;

    // Smooth typing stream simulation
    const interval = setInterval(() => {
      const step = Math.min(Math.floor(Math.random() * 6) + 4, totalChars - current);
      current += step;
      setDisplayedLength(current);

      if (current >= totalChars) {
        clearInterval(interval);
      }
    }, 16);

    return () => clearInterval(interval);
  }, [content, animate]);

  return useMemo(() => {
    if (!animate || displayedLength >= content.length) {
      return content;
    }
    return content.slice(0, displayedLength);
  }, [content, displayedLength, animate]);
}

// "First, launch…", "Second, target…": moves written as paragraphs, so the word that counts them stands out
const ORDINAL = /^(First|Second|Third|Fourth|Fifth|Finally)(?=,\s)/;
// "**STOP:**" and "**START:**" keep the plan's red and green
const STOP_START = /^\*\*(stop|start)\b[^*]*\*\*/i;

export function MarkdownContent({
  content,
  className = "",
  animate = false,
  tone = "plain",
}: MarkdownContentProps) {
  const answer = tone === "answer";
  const heading = answer ? display : "tracking-tight";
  const activeContent = useTyped(content, animate);

  if (!activeContent) return null;

  // Split by double newline to identify block elements. A heading always ends its block,
  // so text written straight under it (no blank line) isn't swallowed into the heading.
  // A list written straight under a line ("**STOP**" then "- Posting…") gets its own block too,
  // or it would show as plain lines with their "- " still on them.
  const blocks = activeContent
    .replace(/^(#{1,6}\s.*)\n(?=\S)/gm, "$1\n\n")
    .split(/\n\s*\n/)
    .flatMap(splitListRuns);
  const isTyping = animate && activeContent.length < content.length;

  return (
    <div
      className={`space-y-3.5 text-body text-[15px] leading-[1.7] font-normal [overflow-wrap:anywhere] ${className}`}
    >
      {blocks.map((block, idx) => {
        const trimmed = block.trim();
        if (!trimmed) return null;
        const isLastBlock = idx === blocks.length - 1;

        // Horizontal rule
        if (trimmed === "---" || trimmed === "***" || trimmed === "___") {
          return <hr key={idx} className="border-t border-line my-4" />;
        }

        // Header 3 and deeper (the AI sometimes writes "#### STOP / START"; it shouldn't show the hashes)
        if (/^#{3,6}\s/.test(trimmed)) {
          return (
            <h4
              key={idx}
              className={`${answer ? "text-[18px] leading-[1.3]" : "text-[15px]"} font-semibold text-ink pt-2 ${heading}`}
            >
              {renderInline(trimmed.replace(/^#{3,6}\s+/, ""))}
              {isLastBlock && isTyping && (
                <span className="inline-block w-1.5 h-3.5 ml-1 bg-soft align-middle" />
              )}
            </h4>
          );
        }

        // Header 2
        if (trimmed.startsWith("## ")) {
          return (
            <h3
              key={idx}
              className={`${answer ? "text-[18px] leading-[1.3]" : "text-[16px]"} font-semibold text-ink pt-2.5 ${heading}`}
            >
              {renderInline(trimmed.replace(/^##\s+/, ""))}
              {isLastBlock && isTyping && (
                <span className="inline-block w-1.5 h-3.5 ml-1 bg-soft align-middle" />
              )}
            </h3>
          );
        }

        // Header 1
        if (trimmed.startsWith("# ")) {
          return (
            <h2
              key={idx}
              className={`text-[18px] font-semibold text-ink pt-3 ${heading}`}
            >
              {renderInline(trimmed.replace(/^#\s+/, ""))}
              {isLastBlock && isTyping && (
                <span className="inline-block w-1.5 h-4 ml-1 bg-soft align-middle" />
              )}
            </h2>
          );
        }

        // Blockquote (clean, no italics)
        if (trimmed.startsWith("> ")) {
          const quoteLines = trimmed
            .split("\n")
            .map((l) => l.replace(/^>\s?/, ""));
          return (
            <blockquote
              key={idx}
              className="border-l-2 border-line-hover pl-3.5 py-1 text-soft my-2 bg-surface/40 rounded-r-md"
            >
              {quoteLines.map((line, li) => (
                <p key={li}>{renderInline(line)}</p>
              ))}
            </blockquote>
          );
        }

        // List block (numbered or bullet)
        const lines = trimmed.split("\n");
        const isBulletList = lines.every((l) => /^\s*[-*•]\s+/.test(l));
        const isNumberedList = lines.every((l) => /^\s*\d+\.\s+/.test(l));

        if (isBulletList) {
          return (
            <ul key={idx} className={`${answer ? "space-y-2.5" : "space-y-1.5"} my-2 pl-0.5`}>
              {lines.map((l, li) => {
                const itemText = l.replace(/^\s*[-*•]\s+/, "");
                return (
                  <li key={li} className="flex items-start gap-2.5">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${answer ? "mt-[10px]" : "bg-dim mt-2 opacity-80"}`} style={answer ? { background: MARK.purple } : undefined} />
                    <span className="flex-1 min-w-0">{renderInline(itemText)}</span>
                  </li>
                );
              })}
            </ul>
          );
        }

        if (isNumberedList) {
          return (
            <ol key={idx} className={`${answer ? "space-y-3" : "space-y-1.5"} my-2 pl-0.5`}>
              {lines.map((l, li) => {
                const match = l.match(/^\s*(\d+)\.\s+(.*)/);
                const num = match ? match[1] : `${li + 1}`;
                const itemText = match ? match[2] : l;
                return (
                  <li key={li} className="flex items-start gap-2.5">
                    <span
                      className={`tabular-nums shrink-0 ${answer ? "font-semibold min-w-4" : "text-[13px] font-medium text-muted w-4 text-right"}`}
                      style={answer ? { color: MARK.purple } : undefined}
                    >
                      {num}.
                    </span>
                    <span className="flex-1 min-w-0">{renderInline(itemText)}</span>
                  </li>
                );
              })}
            </ol>
          );
        }

        // Regular paragraph with potential soft linebreaks
        const sublines = trimmed.split("\n");
        if (sublines.length > 1) {
          return (
            <p key={idx} className="text-body">
              {sublines.map((line, li) => (
                <React.Fragment key={li}>
                  {renderInline(line)}
                  {li < sublines.length - 1 && <br />}
                </React.Fragment>
              ))}
              {isLastBlock && isTyping && (
                <span className="inline-block w-1.5 h-3.5 ml-1 bg-soft align-middle" />
              )}
            </p>
          );
        }

        const ordinal = answer ? trimmed.match(ORDINAL)?.[0] : undefined;
        const side = answer ? trimmed.match(STOP_START)?.[1].toLowerCase() : undefined;
        return (
          <p
            key={idx}
            // An answer opens with its point: a shade brighter and a size up, when there's more under it
            className={answer && idx === 0 && blocks.length > 1 ? "text-[16px] leading-[1.65] text-ink" : "text-body"}
          >
            {side ? (
              <strong className="font-semibold" style={{ color: side === "stop" ? MARK.red : MARK.green }}>
                {trimmed.match(STOP_START)![0].slice(2, -2)}
              </strong>
            ) : (
              ordinal && (
                <strong className="font-semibold" style={{ color: MARK.purple }}>
                  {ordinal}
                </strong>
              )
            )}
            {renderInline(side ? trimmed.replace(STOP_START, "") : trimmed.slice(ordinal?.length ?? 0))}
            {isLastBlock && isTyping && (
              <span className="inline-block w-1.5 h-3.5 ml-1 bg-soft align-middle" />
            )}
          </p>
        );
      })}
    </div>
  );
}
