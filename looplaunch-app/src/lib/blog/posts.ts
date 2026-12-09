/**
 * Every blog post, newest first. To add one: write it as a module in src/content/blog/ (copy the
 * shape of virtual-cmo-vs-fractional-cmo.tsx) and add it to the list below. The blog index, the
 * post page, the sitemap and the public-page list in proxy.ts all read from here.
 */

import type { BlogPost } from "./types";
import virtualCmoVsFractionalCmo from "@/content/blog/virtual-cmo-vs-fractional-cmo";

export const POSTS: BlogPost[] = [virtualCmoVsFractionalCmo].sort((a, b) =>
  b.meta.publishedAt.localeCompare(a.meta.publishedAt)
);

export function getPost(slug: string): BlogPost | undefined {
  return POSTS.find((post) => post.meta.slug === slug);
}

/** "2026-12-08" → "December 8, 2026", the same on the server and in every time zone. */
export function formatPostDate(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}
