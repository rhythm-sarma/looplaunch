/**
 * Industry codes for the Loop Launch frameworks (Supabase framework_chunks, metadata.industry).
 *
 * Every framework passage is tagged with one short code: beauty, fashion, fnb, hfw, cce or saas, or
 * general / neuromarketing, which every business gets. A company's industry is free text written by
 * the business profiler ("Fashion & Apparel / Thrift", "Cafe & Restaurant", "AI Automation Agency"),
 * and the search used to compare that text with the codes, so "fnb", "hfw" and "cce" never matched
 * anyone (found 2026-12-24). Both the search (framework-retriever.ts) and the ingest script
 * (scripts/ingest-frameworks.ts) turn words into codes here, so the two can't drift apart.
 *
 * Fashion covers clothing, footwear and jewellery & accessories, as the founder's research forms do.
 */

export type IndustryCode = "fnb" | "hfw" | "beauty" | "fashion" | "cce" | "saas";

const RULES: [IndustryCode, RegExp][] = [
  ["fnb", /\bf\s*(?:&|and|n)\s*b\b|\bfandb\b|\bfnb\b|food|beverage|restaurant|caf[eé]|bakery|\bbakes?\b|coffee|\bteas?\b|\bdrinks?\b|snack|cloud kitchen|catering|dessert|\bsweets?\b|juice|brew|dining|\bqsr\b|chocolate|ice cream|pizza|burger/i],
  ["hfw", /health|fitness|wellness|\bgyms?\b|yoga|nutrition|supplement|\bdiet|pilates|ayurved|meditation|\bhfw\b|physio/i],
  ["beauty", /beauty|skin|cosmetic|make-?up|personal care|\bhair|salon|grooming|fragrance|perfume|deodorant|\bnails?\b|\bspas?\b/i],
  ["fashion", /fashion|apparel|clothing|clothes|garment|streetwear|activewear|footwear|\bshoes?\b|sneaker|textile|sarees?\b|ethnic wear|thrift|preloved|boutique|jewel|accessor|handbag/i],
  ["cce", /electronic|gadget|smartphone|\bphones?\b|headphone|earbud|\baudio\b|laptop|appliance|\bcce\b|\bmobiles?\b(?!\s*(?:apps?|application|games?|marketing|banking))|charger|power ?banks?|smart ?watch|wearables?/i],
  ["saas", /\bsaas\b|software|\bapps?\b|platform|\bai\b|artificial intelligence|automation|\bit services|\bcloud\b(?! kitchen)|no-?code|developer|\btech\b|technology/i],
];

/** The framework codes a piece of text names, in a fixed order; empty when it names none. */
export function industryCodes(text: string | null | undefined): IndustryCode[] {
  if (!text?.trim()) return [];
  // File names join words with "_", which counts as a letter for \b ("Fashion(comp.)_F&B(individual)")
  const words = text.replace(/_/g, " ");
  const codes = RULES.filter(([, re]) => re.test(words)).map(([code]) => code);
  if (!codes.includes("cce")) return codes;
  // "Consumer Electronics & Technology" is a gadget maker, not a software company; and "Mobile
  // Accessories" sells phone cases, not jewellery (12-25 check), unless other words say fashion
  const fashionBeyondAccessories = FASHION.test(words.replace(/accessor\w*/gi, " "));
  return codes.filter((c) => c !== "saas" && (c !== "fashion" || fashionBeyondAccessories));
}

const FASHION = RULES.find(([code]) => code === "fashion")![1];

/**
 * The passages Loopy reads, from the database's best matches (most similar first). At least
 * `count - 1` come from the business's own industry whenever that many matched, and the last slot
 * goes to whichever passage is next best. The general strategy template reads like every 7-day
 * question, so on 2026-12-25 it filled all four slots for an electronics brand (whose best own
 * passage came 6th, 0.674 against 0.691) and for a SaaS company. Industries whose own passages
 * already won keep the same four.
 */
export function pickFrameworkMatches<T extends { similarity: number; metadata?: { industry?: string } | null }>(
  matches: T[],
  filter: string | null,
  count: number,
): T[] {
  const codes = new Set((filter ?? "").split(" ").filter((c) => c && c !== "general"));
  if (codes.size === 0) return matches.slice(0, count);
  const own = matches.filter((m) => codes.has(m.metadata?.industry ?? ""));
  const chosen = own.slice(0, Math.max(0, Math.min(count - 1, own.length)));
  const rest = matches.filter((m) => !chosen.includes(m));
  return [...chosen, ...rest.slice(0, count - chosen.length)].sort((a, b) => b.similarity - a.similarity);
}

/**
 * The codes a framework file's name gives. The company's own name is left out first: the founder's
 * research forms are named "… - loop tech", and "tech" alone reads as software.
 */
export function fileIndustryCodes(fileName: string): IndustryCode[] {
  const name = fileName.replace(/\.[a-z0-9]+$/i, "").replace(/_/g, " ").replace(/\bloop[\s-]*(?:tech|launch)\b/gi, " ");
  return industryCodes(name);
}

/**
 * The industry filter for the framework search. Codes come from the profiler's industry first; the
 * dropdown pick can be wrong (a phone maker picking "Tech & SaaS"), so it and the core offer only
 * count when the industry names no code. Several codes are joined with spaces: the database keeps a
 * passage when the filter contains its code (migration 002), so "fnb hfw" keeps both. With no code at
 * all it is "general": only the general and neuromarketing passages match. (Sending the raw text
 * instead let the database's contains-match find "cce" inside "Business Success Coaching".)
 * Null, which keeps every industry, only when nothing at all is known about the business.
 */
export function industryFilter(business: { industry?: string; pickedIndustry?: string; coreOffer?: string }): string | null {
  const codes = [business.industry, business.pickedIndustry, business.coreOffer].map(industryCodes).find((c) => c.length > 0);
  if (codes) return codes.join(" ");
  return [business.industry, business.pickedIndustry, business.coreOffer].some((t) => t?.trim()) ? "general" : null;
}

/** A heading line that starts a new industry inside one document: "STRATEGY RECORD 02 · JEWELLERY", "For Food & Beverages". */
const SECTION_HEADING = /^(?:STRATEGY RECORD \d+\s*[·:|-]\s*(.+?)|For ([A-Z][A-Za-z &]{2,30}?))\s*$/gm;

/**
 * Splits a document at its industry headings, so a file that covers several industries (the fashion
 * strategy records hold clothing, footwear and jewellery; one content-script file has Clothing,
 * Jewellery and Food & Beverages parts) gets each part tagged on its own. Text before the first heading,
 * and every part whose heading names no single industry, has code null: the file's own tag applies.
 */
export function industrySections(text: string): { code: IndustryCode | null; text: string }[] {
  const sections: { code: IndustryCode | null; text: string }[] = [];
  let start = 0;
  let code: IndustryCode | null = null;
  for (const m of text.matchAll(SECTION_HEADING)) {
    const named = industryCodes(m[1] ?? m[2]);
    if (named.length !== 1) continue;
    if (m.index! > start) sections.push({ code, text: text.slice(start, m.index) });
    start = m.index!;
    code = named[0];
  }
  sections.push({ code, text: text.slice(start) });
  return sections.filter((s) => s.text.trim().length > 0);
}
