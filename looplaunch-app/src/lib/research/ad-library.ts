/**
 * The Ad Library step of the research: the ads Google's Ads Transparency Center has on
 * record for one competitor in the researched market, found three ways so that neither big
 * brands nor small startups are missed:
 *
 *  1. By company name and brand name. Big companies advertise under their legal name
 *     (Wild Stone as "McNroe Consumer Products"), and many of those ads point to Amazon,
 *     YouTube or a shop, not the brand's site, so a website search misses them.
 *  2. By website. A startup whose ad account has an unrelated legal name, or an agency
 *     running a brand's ads, still points the ads to the brand's site.
 *  3. Accounts matched only loosely by name ("Snitch Apparels", "Park Avenue hotel") count
 *     only if some of their ads point to the competitor's website (see advertiser-match.ts).
 *
 * Google's free site answers first (transparency.ts). When it refuses or fails, the ads
 * come from paid SerpApi lookups instead, within the ledger's "ad_library" budget. Finding
 * accounts by name has no paid stand-in: then the website lookup is all there is.
 */

import type { AdvertiserAdCreative, CompetitorIntelligence } from "../intelligence/types";
import { matchAccount, nameKey, nameMentions, type AccountMatch } from "./advertiser-match";
import { registrableDomain } from "./domains";
import type { ResearchLedger } from "./ledger";
import type { SearchMarket } from "./market";
import type { AdLibraryData, ProviderResult, SerpApiClient } from "./serpapi";
import type { AdvertiserAccount, CreativeFilter, TransparencyClient } from "./transparency";

export interface AdLibraryTarget {
  name: string;
  domain?: string;
  /** The company that owns the brand, when known */
  company?: string;
}

export interface AdLibraryLookup {
  query: string;
  provider: "adstransparency" | "serpapi";
  ok: boolean;
  fromCache: boolean;
  fetchedAt?: string;
}

export interface AdLibraryResult {
  status: NonNullable<CompetitorIntelligence["transparencyStatus"]>;
  /** Every ad found (not yet capped), newest data from the lookups */
  creatives: AdvertiserAdCreative[];
  accounts: NonNullable<CompetitorIntelligence["adAccounts"]>;
  adsOnRecord?: { min: number; max: number };
  /** Ads pointing to the website from accounts that aren't the competitor's (resellers, agencies) */
  dropped: number;
  /** True when at least one name lookup worked */
  searchedByName: boolean;
  /** Accounts matched by name that also run the analysed business's own ads (a sister brand), so left out */
  sharedWithOwn: string[];
  lookups: AdLibraryLookup[];
}

export interface AdLibraryContext {
  /** Google's free site; null skips it (paid lookups by website only, as before Dec 2026) */
  free: TransparencyClient | null;
  serp: SerpApiClient;
  /** False once SerpApi has no key or no searches left */
  serpAllowed: () => boolean;
  /** Called when a paid lookup shows SerpApi has no key or no searches left */
  blockSerp: () => void;
  ledger: ResearchLedger;
  market: SearchMarket;
  /**
   * Ad accounts whose ads point to the analysed business's own website. A competitor owned
   * by the same company (Secret Temptation and Wild Stone are both McNroe's) would otherwise
   * show the business's own ads as a competitor's.
   */
  ownAccounts?: Set<string>;
}

export async function lookUpAdLibrary(target: AdLibraryTarget, ctx: AdLibraryContext): Promise<AdLibraryResult> {
  const domain = registrableDomain(target.domain || "");
  const lookups: AdLibraryLookup[] = [];

  // ── 1. Ad accounts by company name and brand name (free site only) ──
  const candidates = new Map<string, AdvertiserAccount & { match: AccountMatch }>();
  let nameLookups = 0;
  let searchedByName = false;
  if (ctx.free) {
    const names = [target.company, target.name].filter((n): n is string => Boolean(n && nameKey(n).length >= 2));
    const unique = names.filter((n, i) => names.findIndex((m) => nameKey(m) === nameKey(n)) === i);
    for (const name of unique) {
      nameLookups++;
      const res = await ctx.free.advertisers(name, { ledger: ctx.ledger });
      if (!res.ok) continue;
      searchedByName = true;
      for (const account of res.data) {
        const match = matchAccount(account.name, account.country, target, ctx.market.iso2);
        const known = candidates.get(account.id);
        if (match && (!known || (known.match.strength === "weak" && match.strength === "strong"))) candidates.set(account.id, { ...account, match });
      }
    }
  }

  const ads = async (filter: CreativeFilter, label: string): Promise<AdLibraryData | null> => {
    if (ctx.free) {
      const res = await ctx.free.creatives(filter, ctx.market, { ledger: ctx.ledger });
      track(lookups, label, "adstransparency", res);
      if (res.ok) return res.data;
    }
    if (!ctx.serpAllowed() || !ctx.ledger.take("ad_library")) return null;
    const call = { ledger: ctx.ledger, purpose: "ad_library" as const };
    const res =
      "domain" in filter
        ? await ctx.serp.adLibrary(filter.domain, ctx.market, call)
        : await ctx.serp.adLibraryByAdvertisers(filter.advertiserIds, ctx.market, call);
    track(lookups, label, "serpapi", res);
    if (!res.ok && (res.kind === "quota" || res.kind === "not_configured")) ctx.blockSerp();
    return res.ok ? res.data : null;
  };

  // ── 2. Ads pointing to the website ──
  const site = domain ? await ads({ domain }, domain) : null;

  // ── 3. Loose name matches count only if their ads point to the website; the business's own accounts never ──
  const own = ctx.ownAccounts ?? new Set<string>();
  const pointsToSite = new Set((site?.creatives || []).map((cr) => cr.advertiserId).filter(Boolean));
  const matched = [...candidates.values()].filter((c) => c.match.strength === "strong" || pointsToSite.has(c.id));
  const sharedWithOwn = matched.filter((c) => own.has(c.id)).map((c) => c.name);
  const accepted = matched.filter((c) => !own.has(c.id));
  const acceptedIds = new Set(accepted.map((a) => a.id));

  // ── 4. Every ad from those accounts, wherever it points ──
  const fromAccounts = accepted.length ? await ads({ advertiserIds: accepted.map((a) => a.id) }, `${target.name} ad accounts`) : null;

  // ── 5. Merge ──
  const kept = new Map<string, AdvertiserAdCreative>();
  const websiteAccounts = new Map<string, string>();
  let dropped = 0;
  let siteKept = 0;
  for (const cr of site?.creatives || []) {
    if (cr.advertiserId && own.has(cr.advertiserId)) continue;
    const theirs =
      (cr.advertiserId !== undefined && acceptedIds.has(cr.advertiserId)) ||
      matchAccount(cr.advertiser, undefined, target, ctx.market.iso2) !== null ||
      nameMentions(cr.advertiser, target.name, domain) ||
      (target.company ? nameMentions(cr.advertiser, target.company, "") : false);
    if (!theirs) {
      dropped++;
      continue;
    }
    siteKept++;
    if (cr.advertiserId && !acceptedIds.has(cr.advertiserId)) websiteAccounts.set(cr.advertiserId, cr.advertiser);
    kept.set(cr.id, cr);
  }
  for (const cr of fromAccounts?.creatives || []) if (!kept.has(cr.id)) kept.set(cr.id, cr);

  const creatives = [...kept.values()].map((cr) => ({
    ...cr,
    targetDomain: domain || cr.targetDomain,
    competitorName: target.name,
    region: ctx.market.iso2,
    advertiserMatchesCompetitor: true,
  }));

  const accounts: NonNullable<CompetitorIntelligence["adAccounts"]> = [
    ...accepted.map((a) => ({ id: a.id, name: a.name, country: a.country, matchedBy: a.match.matchedBy })),
    ...[...websiteAccounts.entries()].map(([id, name]) => ({ id, name, matchedBy: "website" as const })),
  ];

  // How many ads Google has on record: the larger of the accounts' total and the site's.
  const totals: Array<{ min: number; max: number }> = [];
  if (fromAccounts?.total) totals.push(fromAccounts.total);
  if (site) totals.push(dropped === 0 && site.total ? site.total : { min: siteKept, max: siteKept });
  const adsOnRecord = totals.length
    ? {
        min: Math.max(creatives.length, ...totals.map((t) => t.min)),
        max: Math.max(creatives.length, ...totals.map((t) => t.max)),
      }
    : creatives.length
      ? { min: creatives.length, max: creatives.length }
      : searchedByName && accepted.length === 0
        ? { min: 0, max: 0 }
        : undefined;

  const attempted = lookups.length > 0 || nameLookups > 0;
  const anyWorked = lookups.some((l) => l.ok) || (searchedByName && accepted.length === 0);
  const status: AdLibraryResult["status"] =
    creatives.length > 0
      ? "verified_has_ads"
      : !attempted
        ? "not_verified"
        : !anyWorked
          ? "api_error"
          : dropped > 0
            ? "insufficient_evidence"
            : "no_ads_found";

  return { status, creatives, accounts, adsOnRecord, dropped, searchedByName, sharedWithOwn, lookups };
}

function track<T>(lookups: AdLibraryLookup[], query: string, provider: AdLibraryLookup["provider"], res: ProviderResult<T>) {
  lookups.push({ query, provider, ok: res.ok, fromCache: res.ok && res.fromCache, fetchedAt: res.ok ? res.fetchedAt : undefined });
}

/** Run `work` over `items`, at most `limit` at a time (gentle on Google's free site). */
export async function eachLimited<T>(items: T[], limit: number, work: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const lanes = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) await work(items[next++]);
  });
  await Promise.all(lanes);
}
