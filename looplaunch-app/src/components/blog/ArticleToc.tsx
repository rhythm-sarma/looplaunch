"use client";

import { useEffect, useRef, useState } from "react";
import type { TocItem } from "@/lib/blog/types";

/** Which section the reader is in: the last one whose top has passed a line a third of the way down the screen. */
function useActiveSection(ids: string[]) {
  const [active, setActive] = useState(ids[0]);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const line = window.innerHeight * 0.33;
      let current = ids[0];
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      setActive(current);
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [ids]);
  return active;
}

function TocList({ items, active, onPick }: { items: TocItem[]; active: string; onPick?: () => void }) {
  return (
    <ol className="post-toc-list">
      {items.map((item) => (
        <li key={item.id}>
          <a href={`#${item.id}`} aria-current={item.id === active ? "location" : undefined} onClick={onPick}>
            {item.label}
          </a>
        </li>
      ))}
    </ol>
  );
}

/**
 * The post's contents. On wide screens it stays beside the text and marks the section being read;
 * on narrower ones it is a list that opens above the text and closes again once a section is picked.
 */
export function ArticleToc({ items }: { items: TocItem[] }) {
  const [ids] = useState(() => items.map((item) => item.id));
  const active = useActiveSection(ids);
  const mobile = useRef<HTMLDetailsElement>(null);

  return (
    <>
      <nav className="post-toc" aria-labelledby="post-toc-title">
        <h2 id="post-toc-title" className="post-toc-title">
          In this post
        </h2>
        <TocList items={items} active={active} />
      </nav>
      <details ref={mobile} className="post-toc-mobile">
        <summary>
          <span>In this post</span>
          <span className="post-toc-mobile-icon" aria-hidden="true" />
        </summary>
        <nav aria-label="In this post">
          <TocList items={items} active={active} onPick={() => mobile.current?.removeAttribute("open")} />
        </nav>
      </details>
    </>
  );
}

/** A bar along the top of the screen that fills as the post is read. */
export function ReadingProgress({ targetId }: { targetId: string }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const target = document.getElementById(targetId);
      if (!target || !bar.current) return;
      const rect = target.getBoundingClientRect();
      const total = rect.height - window.innerHeight;
      const done = total > 0 ? Math.min(1, Math.max(0, -rect.top / total)) : 1;
      bar.current.style.transform = `scaleX(${done})`;
    };
    const onScroll = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [targetId]);
  return <div ref={bar} className="post-progress" aria-hidden="true" />;
}
