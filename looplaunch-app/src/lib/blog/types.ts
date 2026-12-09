import type { JSX } from "react";

/** One entry in a post's table of contents: the id of a <section> in the post and a short label for it. */
export interface TocItem {
  id: string;
  label: string;
}

export interface FaqItem {
  q: string;
  a: string;
}

export interface BlogPostMeta {
  /** The URL is /blog/<slug>. */
  slug: string;
  /** The page's <title>, exactly as the author wrote it (no "| Loop Launch" added). */
  seoTitle: string;
  /** The meta description, also shown on the blog index. */
  description: string;
  /** The h1, one string per line so the big title breaks where it reads best. */
  headlineLines: string[];
  /** Shown under the h1. */
  subtitle: string;
  /** A few short lines from the post, set large beside it on the blog index. */
  excerpt: string[];
  author: { name: string; role: string; initials: string };
  /** ISO date, e.g. "2026-12-08". */
  publishedAt: string;
  readMinutes: number;
  toc: TocItem[];
  /** Shown in the post and sent to search engines as FAQ structured data. */
  faq: FaqItem[];
}

export interface BlogPost {
  meta: BlogPostMeta;
  Body: () => JSX.Element;
}
