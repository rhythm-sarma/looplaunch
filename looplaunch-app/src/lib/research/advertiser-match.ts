/**
 * Which Google ad accounts belong to a competitor.
 *
 * Google shows each ad account under its verified legal name: Wild Stone's ads run as
 * "MCNROE CONSUMER PRODUCTS PVT LTD", Snitch's as "SNITCH APPARELS PRIVATE LIMITED". So a
 * brand name alone finds nothing for many big companies, and a loose match finds strangers
 * ("Park Avenue hotel" isn't the Park Avenue deodorant brand).
 *
 *  strong  The account's name IS the company's or the brand's name, once legal endings
 *          (Pvt Ltd, Limited, Inc…) are set aside. A brand-name match from another
 *          country is only weak.
 *  weak    The account's name starts with the company or brand name ("Snitch Apparels").
 *          Kept only when some of that account's ads point to the competitor's own website.
 *
 * Pure functions; safe anywhere.
 */

import { registrableDomain } from "./domains";

/** Legal endings left off before names are compared ("Godrej Consumer Products Limited" = "Godrej Consumer Products"). */
const LEGAL_WORDS = new Set([
  "private", "pvt", "limited", "ltd", "llp", "llc", "lp", "inc", "incorporated", "plc", "corp", "corporation",
  "co", "company", "gmbh", "ag", "sa", "srl", "spa", "bv", "nv", "opc", "pte", "pty",
]);

/** A name in the form names are compared in: lower case, plain letters and digits, no legal ending. */
export function nameKey(name: string | undefined | null): string {
  const words = (name || "")
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\([^)]*\)/g, " ") // "(India)", "(formerly …)"
    .replace(/&/g, " and ")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .split(" ")
    .filter(Boolean);
  while (words.length > 1 && LEGAL_WORDS.has(words[words.length - 1])) words.pop();
  return words.join(" ");
}

const compact = (key: string) => key.replace(/ /g, "");

export interface AccountTarget {
  /** Brand name as buyers know it ("Fogg") */
  name: string;
  /** The company that owns the brand, when known ("Vini Cosmetics") */
  company?: string;
  domain?: string;
}

export interface AccountMatch {
  strength: "strong" | "weak";
  matchedBy: "company" | "brand";
}

/**
 * How an ad account's name relates to a competitor, or null when it doesn't.
 * `accountCountry` is the account's country code ("IN"); `marketIso2` the researched market's.
 */
export function matchAccount(accountName: string, accountCountry: string | undefined, target: AccountTarget, marketIso2: string): AccountMatch | null {
  const account = nameKey(accountName);
  if (!account) return null;
  // "Nivea India Pvt Ltd" is Nivea's company in India.
  const forms = [...new Set([account, account.replace(/ india$/, "")])].filter(Boolean);
  const company = nameKey(target.company);
  const brand = nameKey(target.name);
  const label = (registrableDomain(target.domain || "").split(".")[0] || "").replace(/[^a-z0-9]/g, "");

  const equals = (key: string, min = 3) => compact(key).length >= min && forms.some((f) => compact(f) === compact(key));
  const startsWith = (key: string) => compact(key).length >= 3 && forms.some((f) => f.startsWith(`${key} `));

  if (company && equals(company)) return { strength: "strong", matchedBy: "company" };
  if (equals(brand) || (label.length >= 4 && equals(label, 4))) {
    const sameCountry = !accountCountry || accountCountry.toUpperCase() === marketIso2.toUpperCase();
    return { strength: sameCountry ? "strong" : "weak", matchedBy: "brand" };
  }
  if (company && startsWith(company)) return { strength: "weak", matchedBy: "company" };
  if (startsWith(brand)) return { strength: "weak", matchedBy: "brand" };
  // "parkavenuehotels" starts with the site name "parkavenue": still only a lead.
  if (label.length >= 5 && forms.some((f) => compact(f).startsWith(label))) return { strength: "weak", matchedBy: "brand" };
  return null;
}

/**
 * Older, looser test kept for ads already found through the competitor's website:
 * the advertiser's name contains the brand name or the site's name.
 */
export function nameMentions(advertiser: string, competitor: string, domain: string): boolean {
  const a = advertiser.toLowerCase();
  const label = (domain.split(".")[0] || "").toLowerCase();
  return (competitor.length >= 3 && a.includes(competitor.toLowerCase())) || (label.length >= 3 && a.includes(label));
}
