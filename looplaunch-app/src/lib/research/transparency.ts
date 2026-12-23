/**
 * Google's public Ads Transparency Center (adstransparency.google.com), asked directly.
 * Free and keyless: the same requests the site's own search box and results page make.
 *
 * - advertisers(name): the search box suggestions. Ad accounts whose name matches, with
 *   their IDs, country and Google's rounded count of ads. It's the only way to find an
 *   account by company name: SerpApi's Transparency Center engine searches by website only.
 * - creatives(filter): ads on record in one country, by website or by ad account IDs, with
 *   the account behind each, preview, dates and (for website searches) the site it points to.
 *
 * Google limits how often the site may be asked (HTTP 429, or its "unusual traffic" page).
 * Requests are spaced MIN_GAP_MS apart. After a refusal every call fails at once for
 * PAUSE_MS (doubling while refusals continue), on this whole server, so analyses fall
 * back to paid SerpApi lookups instead of waiting. Results go through the research
 * cache: ad account names for ADVERTISER_CACHE_TTL_HOURS (30 days), ads like other results.
 *
 * Response fields (checked Dec 2026; numbered keys, as the site's own code reads them):
 *   suggestions  {"1": [{"1": {"1": name, "2": "AR…" id, "3": "IN", "4": {"2": {"1": min, "2": max}}}} | {"2": {"1": domain}}]}
 *   creatives    {"1": [{"1": "AR…", "2": "CR…", "3": preview, "4": 1 text | 2 image | 3 video,
 *                 "6": {"1": first shown, Unix s}, "7": {"1": last shown}, "12": account name,
 *                 "13": days shown, "14": website}], "2": next page, "4": total min, "5": total max}
 */

import type { AdvertiserAdCreative } from "../intelligence/types";
import { cacheKey, type ResearchCache } from "./cache";
import type { ResearchConfig } from "./config";
import type { ResearchLedger } from "./ledger";
import type { SearchMarket } from "./market";
import { previewImageUrl, type AdLibraryData, type ProviderResult } from "./serpapi";

const ENDPOINT = "https://adstransparency.google.com/anji/_/rpc/SearchService/";
const TIMEOUT_MS = 10_000;
/**
 * How long to stop asking after Google refuses; doubled after each refusal in a row, up to
 * MAX_PAUSE_MS. (In testing, a burst of ~100 requests in 20 minutes got one IP refused for
 * over an hour, the whole site included.)
 */
const PAUSE_MS = 30 * 60_000;
const MAX_PAUSE_MS = 6 * 60 * 60_000;
/** Requests to the site are spaced at least this far apart on this server, so analyses never burst */
const MIN_GAP_MS = 300;
/** Bump when a parser changes, so cached results parsed the old way aren't reused. */
const PARSER_VERSION = 1;
/** Ads asked for per lookup: enough to show a few and to see which accounts point to a website */
const CREATIVES_PER_LOOKUP = 40;

export interface AdvertiserAccount {
  /** Transparency Center advertiser ID ("AR04875325817023889409") */
  id: string;
  /** Verified (usually legal) name, as Google shows it */
  name: string;
  /** Country code of the account ("IN") */
  country?: string;
  /** Google's rounded count of the account's ads, anywhere */
  adsOnRecord?: { min: number; max: number };
}

export type CreativeFilter = { domain: string } | { advertiserIds: string[] };

export interface TransparencyClient {
  advertisers(name: string, ctx: { ledger: ResearchLedger }): Promise<ProviderResult<AdvertiserAccount[]>>;
  creatives(filter: CreativeFilter, market: SearchMarket, ctx: { ledger: ResearchLedger }): Promise<ProviderResult<AdLibraryData>>;
}

// ──────────────────────────────────────────────
// Parsers (pure)
// ──────────────────────────────────────────────

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" && !Array.isArray(v) ? (v as Json) : {});
const list = (v: unknown): Json[] => (Array.isArray(v) ? v.map(obj) : []);
const str = (v: unknown): string => (typeof v === "string" ? v.trim() : typeof v === "number" ? String(v) : "");
const int = (v: unknown): number | undefined => {
  const n = typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v) ? Number(v) : NaN;
  return Number.isFinite(n) ? n : undefined;
};

function range(min: unknown, max: unknown): { min: number; max: number } | undefined {
  const lo = int(min);
  const hi = int(max) ?? lo;
  if (lo === undefined || hi === undefined) return undefined;
  return { min: Math.min(lo, hi), max: Math.max(lo, hi) };
}

function isoFromSeconds(v: unknown): string | undefined {
  const n = int(obj(v)["1"]);
  return n && n > 0 ? new Date(n * 1000).toISOString() : undefined;
}

export function parseAdvertiserSuggestions(data: unknown): AdvertiserAccount[] {
  const seen = new Set<string>();
  const accounts: AdvertiserAccount[] = [];
  for (const entry of list(obj(data)["1"])) {
    const a = obj(entry["1"]);
    const id = str(a["2"]);
    const name = str(a["1"]);
    if (!/^AR\d+$/.test(id) || !name || seen.has(id)) continue;
    seen.add(id);
    const counts = obj(obj(a["4"])["2"]);
    accounts.push({ id, name, country: str(a["3"]) || undefined, adsOnRecord: range(counts["1"], counts["2"]) });
  }
  return accounts;
}

export function parseTransparencyCreatives(data: unknown, collectedAt: string, iso2: string): AdLibraryData {
  const root = obj(data);
  const seen = new Set<string>();
  const creatives: AdvertiserAdCreative[] = [];
  for (const c of list(root["1"])) {
    const id = str(c["2"]);
    const advertiserId = str(c["1"]);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const preview = obj(c["3"]);
    // Image and many text ads come as an <img> of the rendered ad; others as a script preview (not an image).
    const img = str(obj(preview["3"])["2"]).match(/<img[^>]+src="([^"]+)"/i)?.[1];
    const script = str(obj(preview["1"])["4"]);
    const format = int(c["4"]);
    creatives.push({
      id,
      advertiser: str(c["12"]),
      advertiserId: advertiserId || undefined,
      targetDomain: str(c["14"]),
      format: format === 2 ? "image" : format === 3 ? "video" : "text",
      image: previewImageUrl({ image: img, link: script }),
      firstShownAt: isoFromSeconds(c["6"]),
      lastShownAt: isoFromSeconds(c["7"]),
      totalDaysShown: int(c["13"]),
      detailsLink: advertiserId ? `https://adstransparency.google.com/advertiser/${advertiserId}/creative/${id}?region=${iso2}` : undefined,
      source: "google_ads_transparency_center",
      collectedAt,
    });
  }
  return { creatives, total: range(root["4"], root["5"]) };
}

// ──────────────────────────────────────────────
// Client
// ──────────────────────────────────────────────

/** Shared by every analysis on this server: one refusal pauses them all. */
let pausedUntil = 0;
let nextPause = PAUSE_MS;
/** When the next request may start (see MIN_GAP_MS) */
let nextSlot = 0;

/** Tests only: forget earlier refusals and spacing. */
export function resetTransparencyPause(): void {
  pausedUntil = 0;
  nextPause = PAUSE_MS;
  nextSlot = 0;
}

interface ClientOptions {
  cache: ResearchCache;
  config: ResearchConfig;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** Tests pass a no-op so spacing doesn't slow them down */
  sleep?: (ms: number) => Promise<void>;
}

export function createTransparencyClient({
  cache,
  config,
  fetchImpl = fetch,
  now = Date.now,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
}: ClientOptions): TransparencyClient {
  /** Wait for this request's turn, MIN_GAP_MS after the one before. */
  async function takeTurn() {
    const at = Math.max(now(), nextSlot);
    nextSlot = at + MIN_GAP_MS;
    if (at > now()) await sleep(at - now());
  }

  async function call<T>(
    operation: "advertisers" | "creatives",
    request: Json,
    keyParams: Json,
    parse: (data: unknown, fetchedAt: string) => T,
    ttlHours: number,
    ctx: { ledger: ResearchLedger },
    label: string
  ): Promise<ProviderResult<T>> {
    const started = now();
    const purpose = operation === "advertisers" ? "advertiser_lookup" : "ad_library";
    const log = (cacheHit: boolean, success: boolean, error?: string) =>
      ctx.ledger.record({ provider: "adstransparency", operation, query: label, purpose, cacheHit, success, error, durationMs: now() - started });

    const key = cacheKey("adstransparency", operation, { ...keyParams, v: PARSER_VERSION });
    const cached = await cache.get<T>(key);
    if (cached) {
      log(true, true);
      return { ok: true, data: cached.value, fromCache: true, fetchedAt: cached.fetchedAt };
    }
    if (now() < pausedUntil) {
      log(false, false, "rate_limited: paused after Google refused");
      return { ok: false, kind: "rate_limited", message: "Google's Transparency Center asked us to slow down." };
    }

    const path = operation === "advertisers" ? "SearchSuggestions" : "SearchCreatives";
    try {
      await takeTurn();
      const res = await fetchImpl(`${ENDPOINT}${path}?authuser=0`, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ "f.req": JSON.stringify(request) }).toString(),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      const text = await res.text();
      // A refusal is a 429, or a 200 with Google's HTML "unusual traffic" page instead of JSON.
      if (res.status === 429 || (res.ok && /^\s*</.test(text))) {
        pausedUntil = now() + nextPause;
        console.warn(`[AdLibrary] Google's Transparency Center refused (${res.status}); using paid lookups for ${nextPause / 60_000} minutes`);
        nextPause = Math.min(nextPause * 2, MAX_PAUSE_MS);
        log(false, false, `rate_limited: HTTP ${res.status}`);
        return { ok: false, kind: "rate_limited", message: "Google's Transparency Center asked us to slow down." };
      }
      if (!res.ok) {
        log(false, false, `http: HTTP ${res.status}`);
        return { ok: false, kind: "http", message: `HTTP ${res.status}` };
      }
      let data: unknown;
      try {
        data = text.trim() ? JSON.parse(text) : {};
      } catch {
        log(false, false, "provider_error: not JSON");
        return { ok: false, kind: "provider_error", message: "The Transparency Center sent something we couldn't read." };
      }
      nextPause = PAUSE_MS;
      const fetchedAt = new Date(now()).toISOString();
      const parsed = parse(data, fetchedAt);
      const entry = await cache.set(key, { provider: "adstransparency", operation, params: keyParams }, parsed, ttlHours);
      log(false, true);
      return { ok: true, data: parsed, fromCache: false, fetchedAt: entry.fetchedAt };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      log(false, false, `network: ${message}`.slice(0, 300));
      return { ok: false, kind: "network", message };
    }
  }

  return {
    advertisers(name, ctx) {
      const q = name.trim().replace(/\s+/g, " ");
      return call("advertisers", { "1": q, "2": 10, "3": 10 }, { q: q.toLowerCase() }, (data) => parseAdvertiserSuggestions(data), config.advertiserCacheTtlHours, ctx, q);
    },

    creatives(filter, market, ctx) {
      const region = Number(market.region);
      const byDomain = "domain" in filter;
      const ids = byDomain ? [] : [...new Set(filter.advertiserIds)].sort();
      const where: Json = byDomain ? { "12": { "1": filter.domain.toLowerCase(), "2": true } } : { "13": { "1": ids } };
      if (region) where["8"] = [region];
      return call(
        "creatives",
        { "2": CREATIVES_PER_LOOKUP, "3": where, "7": { "1": 1, "2": 0, "3": region || 2840 } },
        byDomain ? { domain: filter.domain.toLowerCase(), region } : { advertiserIds: ids.join(","), region },
        (data, fetchedAt) => parseTransparencyCreatives(data, fetchedAt, market.iso2),
        config.cacheTtlHours,
        ctx,
        byDomain ? filter.domain : `accounts ${ids.join(",")}`
      );
    },
  };
}
