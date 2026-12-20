/**
 * Website Crawler Service
 *
 * Fetches pages directly and reads their text with cheerio, so it needs no extra service.
 * It doesn't run a page's JavaScript: a site that draws its text in the browser gives little.
 */

import type { CrawledPage, CrawlResult } from "../intelligence/types";
import { assertPublicUrl, safeFetch, UnsafeUrlError } from "./url-safety";

// ──────────────────────────────────────────────
// Page Fetcher
// ──────────────────────────────────────────────

/**
 * Fetch one page and read its title, headings, text and links.
 */
async function crawlWithFetch(url: string): Promise<CrawledPage> {
  try {
    console.log(`[Crawler] Fetching: ${url}`);
    // Checks the address and every redirect, and stops reading after 2 MB.
    const { response, body: html } = await safeFetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (compatible; LoopLaunchBot/1.0; +https://looplaunch.co)",
        Accept: "text/html,application/xhtml+xml",
      },
      signal: AbortSignal.timeout(15000), // 15s timeout
    });

    if (!response.ok) {
      return {
        url,
        title: "",
        metaDescription: "",
        headings: [],
        mainContent: "",
        links: [],
        crawledAt: new Date().toISOString(),
        success: false,
        error: `HTTP ${response.status}: ${response.statusText}`,
      };
    }

    return parseHtml(url, html);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    console.warn(`[Crawler] Fetch error for ${url}: ${msg}`);
    return {
      url,
      title: "",
      metaDescription: "",
      headings: [],
      mainContent: "",
      links: [],
      crawledAt: new Date().toISOString(),
      success: false,
      error: msg,
    };
  }
}

// ──────────────────────────────────────────────
// HTML Parser (uses cheerio on server)
// ──────────────────────────────────────────────

/**
 * Parse HTML into a CrawledPage using cheerio.
 */
async function parseHtml(url: string, html: string): Promise<CrawledPage> {
  // Dynamic import — cheerio is only used server-side
  const cheerio = await import("cheerio");
  const $ = cheerio.load(html);

  // Remove script, style, nav, footer elements
  $("script, style, nav, footer, header, iframe, noscript").remove();

  const title = $("title").text().trim();
  const metaDescription =
    $('meta[name="description"]').attr("content")?.trim() || "";

  // Extract headings
  const headings: string[] = [];
  $("h1, h2, h3").each((_, el) => {
    const text = $(el).text().trim();
    if (text) headings.push(text);
  });

  // Extract main content
  const mainContent = $("main, article, [role='main'], .content, #content, body")
    .first()
    .text()
    .replace(/\s+/g, " ")
    .trim();

  // Extract internal links
  const links: string[] = [];
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href");
    if (href && !href.startsWith("#") && !href.startsWith("javascript:")) {
      try {
        const absoluteUrl = new URL(href, url).toString();
        if (absoluteUrl.startsWith("http")) {
          links.push(absoluteUrl);
        }
      } catch {
        // Invalid URL, skip
      }
    }
  });

  return {
    url,
    title,
    metaDescription,
    headings: headings.slice(0, 20), // Cap at 20 headings
    mainContent: truncateContent(mainContent),
    links: [...new Set(links)].slice(0, 50), // Dedupe, cap at 50
    crawledAt: new Date().toISOString(),
    success: true,
  };
}

// ──────────────────────────────────────────────
// Public API
// ──────────────────────────────────────────────

/**
 * Crawl a single website URL.
 */
export async function crawlUrl(url: string): Promise<CrawledPage> {
  // The URL comes from the user: only public internet addresses are crawled.
  try {
    await assertPublicUrl(url);
  } catch (e) {
    const error = e instanceof UnsafeUrlError ? e.message : "That address can't be read.";
    console.warn(`[Crawler] Refused ${url}: ${error}`);
    return { url, title: "", metaDescription: "", headings: [], mainContent: "", links: [], crawledAt: new Date().toISOString(), success: false, error };
  }

  return crawlWithFetch(url);
}

/**
 * Crawl a website and its key subpages (about, pricing, etc.).
 */
export async function crawlWebsite(websiteUrl: string): Promise<CrawlResult> {
  if (!websiteUrl || !websiteUrl.trim().startsWith("http")) {
    return {
      pages: [],
      domain: "",
      totalPages: 0,
      crawledAt: new Date().toISOString(),
    };
  }

  let domain = "";
  try {
    domain = new URL(websiteUrl).hostname;
  } catch {
    return {
      pages: [],
      domain: "",
      totalPages: 0,
      crawledAt: new Date().toISOString(),
    };
  }

  console.log(`[Crawler] Starting website crawl: ${domain}`);

  // The main page and the usual key pages, all at once.
  const subpageUrls = ["/about", "/pricing", "/features", "/products", "/services"].map((path) =>
    new URL(path, websiteUrl).toString()
  );
  const [mainPage, subpageResults] = await Promise.all([
    crawlUrl(websiteUrl),
    Promise.allSettled(subpageUrls.map((url) => crawlUrl(url))),
  ]);

  const allPages: CrawledPage[] = [mainPage];
  for (const result of subpageResults) {
    if (result.status === "fulfilled" && result.value.success) {
      allPages.push(result.value);
    }
  }

  console.log(
    `[Crawler] Crawled ${allPages.length} pages for ${domain} (${allPages.filter((p) => p.success).length} successful)`
  );

  return {
    pages: allPages,
    domain,
    totalPages: allPages.length,
    crawledAt: new Date().toISOString(),
  };
}

/**
 * Convert a CrawlResult into a text summary suitable for Gemini.
 */
export function crawlResultToText(result: CrawlResult): string {
  if (!result.pages.length) {
    return "No website content was successfully crawled.";
  }

  const sections: string[] = [];
  for (const page of result.pages) {
    if (!page.success) continue;

    sections.push(`
--- PAGE: ${page.url} ---
Title: ${page.title}
Description: ${page.metaDescription}
Headings: ${page.headings.join(" | ")}
Content: ${page.mainContent.substring(0, 3000)}
`);
  }

  return sections.join("\n") || "No website content was successfully crawled.";
}

// ──────────────────────────────────────────────
// Helpers
// ──────────────────────────────────────────────

function truncateContent(content: string, maxLength = 8000): string {
  if (content.length <= maxLength) return content;
  return content.substring(0, maxLength) + "... [truncated]";
}
