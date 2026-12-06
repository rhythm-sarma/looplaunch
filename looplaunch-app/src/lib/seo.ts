/**
 * Centralized SEO configuration and site metadata.
 */

// Fallback to production domain if NEXT_PUBLIC_SITE_URL is not set
const DEFAULT_SITE_URL = "https://looplaunch.co";

export function getSiteUrl(): string {
  // Trim first: a value pasted into the host's env settings can carry a trailing newline, which
  // ended up inside every sitemap, robots.txt and JSON-LD URL ("https://looplaunch.co\n/privacy").
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (configured) {
    return configured.replace(/\/+$/, "");
  }
  if (process.env.VERCEL_URL) {
    return `https://${process.env.VERCEL_URL}`;
  }
  if (process.env.RENDER_EXTERNAL_URL) {
    return process.env.RENDER_EXTERNAL_URL;
  }
  return DEFAULT_SITE_URL;
}

export const siteConfig = {
  name: "Loop Launch",
  title: "Loop Launch | Virtual CMO",
  description:
    "Loop Launch builds Loopy, your virtual CMO. Born from our marketing service, it scans your business, competitors and market, then plans your week.",
  url: getSiteUrl(),
  ogImage: `${getSiteUrl()}/og-image.png`,
  keywords: [
    "virtual CMO",
    "Loop Launch",
    "Loopy",
    "Loopy virtual CMO",
    "Loop Launch virtual CMO",
    "AI virtual CMO",
    "virtual chief marketing officer",
    "virtual CMO for founders",
    "virtual CMO for startups",
    "marketing strategy for founders",
    "competitor ad research",
    "brand positioning audit",
    "7-day marketing strategy",
  ],
  links: {
    twitter: "https://twitter.com/looplaunch",
    // Shown in the footer and the legal pages. looplaunch.ai has no mail set up, so this is on .co.
    contact: "work@looplaunch.co",
  },
};
