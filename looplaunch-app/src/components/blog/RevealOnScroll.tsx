"use client";

import { useEffect } from "react";

/** Marks each .blog [data-reveal] element with data-in the first time it scrolls into view (blog.css animates it). */
export function RevealOnScroll() {
  useEffect(() => {
    const root = document.querySelector(".blog");
    if (!root) return;
    root.setAttribute("data-reveal-ready", "");
    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.setAttribute("data-in", "");
          io.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.05 }
    );
    root.querySelectorAll("[data-reveal]:not([data-in])").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return null;
}
