/**
 * Looks up a public Instagram profile by its username, on the server, for the profile score's
 * "Is this you?" card. Free: no AI and, normally, no paid search.
 *
 * 1. Instagram's own profile page, read for its link preview tags (instagram-profile.ts). Only ever
 *    https://www.instagram.com/<handle>/ with a checked handle, never an address the founder typed;
 *    redirects aren't followed (Instagram sends the login page that way when it won't answer); a short
 *    timeout; only the page's first 450 KB at most (the tags are in the first 10 KB).
 * 2. When Instagram won't answer, or shows its error page (a typo, or a profile it's hiding from us):
 *    Google's copy of the page through SerpApi. One paid search (1 of the 250 free a month, or about
 *    ₹0.65 to ₹1.30 on a paid plan), limited per person (LIMITS.instagramGoogle), and only with a key.
 *
 * Instagram blocks servers in data centres (like Render) more than home connections: after a refusal (the
 * login page, a 429, no profile tags) it isn't asked again for 5 minutes, so everyone goes straight to step 2
 * meanwhile. A timeout alone doesn't pause it. Found profiles are
 * kept 15 minutes, so the score that follows "Yes, score this profile" doesn't fetch it again.
 */

import { parseGoogleSearch } from "@/lib/research/serpapi";
import { pageHasEnough, readProfilePage, readSearchResults, type InstagramProfile, type ScreenDetails } from "./instagram-profile";

/** An honest client name: Instagram serves its preview tags to link previewers. */
const USER_AGENT = "Mozilla/5.0 (compatible; ProfilePreview/1.0)";
/** Each of up to two tries */
const PAGE_TIMEOUT_MS = 5_000;
const PAGE_MAX_BYTES = 450 * 1024;
const PICTURE_TIMEOUT_MS = 4_000;
/** Instagram's 150 px pictures are 2 to 15 KB. */
const PICTURE_MAX_BYTES = 80 * 1024;
const SEARCH_TIMEOUT_MS = 10_000;
const SEARCH_MAX_BYTES = 1_500_000;
const FOUND_MS = 15 * 60_000;
const MISSING_MS = 5 * 60_000;
const BACK_OFF_MS = 5 * 60_000;

export const LOOKUP_MESSAGES = {
  notFound: (handle: string) => `We couldn't find @${handle} on Instagram. Check the spelling, or add a screenshot instead.`,
  blocked: "Instagram didn't let us in right now, add a screenshot instead.",
};

export type Lookup = { ok: true; profile: InstagramProfile } | { ok: false; reason: "notFound" | "blocked"; message: string };

interface Deps {
  fetchImpl?: typeof fetch;
  /** SerpApi's key; without one there's no Google step */
  serpApiKey?: string | null;
  /** Asked just before a paid search: false when this person has used their share */
  mayUseGoogle?: () => boolean;
  now?: () => number;
}

type Remembered = { at: number; lookup: Lookup };
type Seen = { at: number; seen: ScreenDetails };
const state = globalThis as unknown as {
  __instagramLookups?: Map<string, Remembered>;
  __instagramSeen?: Map<string, Seen>;
  __instagramBackOffUntil?: number;
};
const remembered = (state.__instagramLookups ??= new Map());
const seenReads = (state.__instagramSeen ??= new Map());

/** For tests: forget every lookup, every screenshot read and any back-off. */
export function forgetLookups() {
  remembered.clear();
  seenReads.clear();
  state.__instagramBackOffUntil = 0;
}

/**
 * What this person's screenshot showed for a handle (profile/read), kept as long as a found profile,
 * so the score after "Yes, score this profile" gets the fresh bio and counts, not an older copy.
 * The photo's place isn't kept: the page cuts the photo out itself.
 */
export function rememberSeen(userId: string, handle: string, seen: ScreenDetails, now = Date.now()) {
  const details = { ...seen };
  delete details.photo;
  const key = `${userId}:${handle}`;
  seenReads.delete(key); // newest last, so the oldest goes first when there are too many
  seenReads.set(key, { at: now, seen: details });
  if (seenReads.size > 500) seenReads.delete(seenReads.keys().next().value as string);
}

/** The screenshot read rememberSeen kept, if it's still fresh. */
export function seenFor(userId: string, handle: string, now = Date.now()): ScreenDetails | undefined {
  const kept = seenReads.get(`${userId}:${handle}`);
  return kept && now - kept.at < FOUND_MS ? kept.seen : undefined;
}

/** Reads a response's body up to a size; with `enough`, stops as soon as it says so. Null when over the size. */
async function readCapped(response: Response, maxBytes: number, enough?: (text: string) => boolean): Promise<Uint8Array | null> {
  const reader = response.body?.getReader();
  if (!reader) return new Uint8Array();
  const chunks: Uint8Array[] = [];
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) {
        if (!enough) return null;
        chunks.push(value.subarray(0, value.byteLength - (size - maxBytes)));
        break;
      }
      chunks.push(value);
      if (enough) {
        text += decoder.decode(value, { stream: true });
        if (enough(text)) break;
      }
    }
  } finally {
    reader.cancel().catch(() => {});
  }
  return Buffer.concat(chunks);
}

/** "blocked" with `refused` when Instagram said no (login page, 429, no profile tags); without, when it was just slow or unreachable. */
type PageResult = { kind: "profile"; profile: InstagramProfile } | { kind: "error-page" } | { kind: "blocked"; why: string; refused?: boolean };

/** Step 1: Instagram's own page. A connection that stalls is tried once more (seen now and then from a Mac). */
async function fromInstagram(handle: string, fetchImpl: typeof fetch): Promise<PageResult> {
  let response: Response | undefined;
  let failure = "network";
  for (let attempt = 0; attempt < 2 && !response; attempt++) {
    try {
      response = await fetchImpl(`https://www.instagram.com/${handle}/`, {
        redirect: "manual",
        cache: "no-store",
        signal: AbortSignal.timeout(PAGE_TIMEOUT_MS),
        headers: { "User-Agent": USER_AGENT, Accept: "text/html", "Accept-Language": "en-US,en;q=0.9" },
      });
    } catch (error) {
      failure = error instanceof Error ? error.name : "network";
    }
  }
  if (!response) return { kind: "blocked", why: failure };
  if (response.status === 404) {
    response.body?.cancel().catch(() => {});
    return { kind: "error-page" };
  }
  if (response.status !== 200) {
    response.body?.cancel().catch(() => {});
    return { kind: "blocked", why: `status ${response.status}`, refused: response.status < 500 };
  }
  const bytes = await readCapped(response, PAGE_MAX_BYTES, pageHasEnough).catch(() => null);
  if (!bytes) return { kind: "blocked", why: "the page stopped arriving" };
  const reading = readProfilePage(new TextDecoder().decode(bytes), handle);
  if (reading.kind === "error-page") return reading;
  if (reading.kind === "unreadable") return { kind: "blocked", why: "no profile tags", refused: true };
  const picture = reading.pictureUrl ? await fetchPicture(reading.pictureUrl, fetchImpl) : undefined;
  return { kind: "profile", profile: { ...reading.profile, picture, from: "instagram" } };
}

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

/** The bytes really are a JPEG, PNG or WebP picture. */
function looksLikeImage(b: Uint8Array): boolean {
  if (b.length < 12) return false;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return true;
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return true;
  return String.fromCharCode(...b.subarray(0, 4)) === "RIFF" && String.fromCharCode(...b.subarray(8, 12)) === "WEBP";
}

/**
 * The profile picture as a data: URL, from Instagram's own picture servers only. Instagram's links stop
 * working within days, so the picture is kept with the score rather than linked. Undefined on any doubt.
 */
export async function fetchPicture(url: string, fetchImpl: typeof fetch = fetch): Promise<string | undefined> {
  let address: URL;
  try {
    address = new URL(url);
  } catch {
    return undefined;
  }
  if (address.protocol !== "https:" || !/(?:^|\.)(?:cdninstagram\.com|fbcdn\.net)$/i.test(address.hostname)) return undefined;
  try {
    const response = await fetchImpl(address.toString(), {
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(PICTURE_TIMEOUT_MS),
      headers: { "User-Agent": USER_AGENT, Accept: "image/jpeg,image/png,image/webp" },
    });
    const type = (response.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
    if (response.status !== 200 || !IMAGE_TYPES.has(type) || Number(response.headers.get("content-length") || 0) > PICTURE_MAX_BYTES) {
      response.body?.cancel().catch(() => {});
      return undefined;
    }
    const bytes = await readCapped(response, PICTURE_MAX_BYTES);
    if (!bytes || !looksLikeImage(bytes)) return undefined;
    return `data:${type};base64,${Buffer.from(bytes).toString("base64")}`;
  } catch {
    return undefined;
  }
}

/** Step 2: Google's copy of the profile page, through SerpApi (one search). Null when it isn't there or the search failed. */
async function fromGoogle(handle: string, apiKey: string, fetchImpl: typeof fetch): Promise<InstagramProfile | null> {
  const url = new URL("https://serpapi.com/search.json");
  url.searchParams.set("engine", "google");
  url.searchParams.set("q", `site:instagram.com "${handle}"`);
  url.searchParams.set("hl", "en");
  url.searchParams.set("num", "10");
  url.searchParams.set("api_key", apiKey);
  try {
    const response = await fetchImpl(url.toString(), { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(SEARCH_TIMEOUT_MS) });
    if (response.status !== 200) {
      response.body?.cancel().catch(() => {});
      console.warn(`[Instagram] Google fallback answered ${response.status}`);
      return null;
    }
    const bytes = await readCapped(response, SEARCH_MAX_BYTES);
    if (!bytes) return null;
    const { organic } = parseGoogleSearch(JSON.parse(new TextDecoder().decode(bytes)));
    const profile = readSearchResults(organic, handle);
    return profile ? { ...profile, from: "google" } : null;
  } catch (error) {
    console.warn("[Instagram] Google fallback failed:", error instanceof Error ? error.message : error);
    return null;
  }
}

/** The public profile for a handle already checked by normaliseHandle. */
export async function findInstagramProfile(handle: string, deps: Deps = {}): Promise<Lookup> {
  const { fetchImpl = fetch, serpApiKey, mayUseGoogle = () => true, now = Date.now } = deps;
  const kept = remembered.get(handle);
  if (kept && now() - kept.at < (kept.lookup.ok ? FOUND_MS : MISSING_MS)) return kept.lookup;

  const remember = (lookup: Lookup) => {
    if (lookup.ok || lookup.reason === "notFound") remembered.set(handle, { at: now(), lookup });
    if (remembered.size > 500) remembered.delete(remembered.keys().next().value as string);
    return lookup;
  };

  let page: PageResult = { kind: "blocked", why: "backing off" };
  if (now() >= (state.__instagramBackOffUntil ?? 0)) {
    page = await fromInstagram(handle, fetchImpl);
    if (page.kind === "profile") {
      console.info("[Instagram] Found a profile on its page");
      return remember({ ok: true, profile: page.profile });
    }
    // A refusal pauses asking Instagram for everyone; one slow answer doesn't
    if (page.kind === "blocked" && page.refused) state.__instagramBackOffUntil = now() + BACK_OFF_MS;
    console.info(`[Instagram] Profile page: ${page.kind === "blocked" ? `refused (${page.why})` : "error page"}`);
  }

  if (serpApiKey && mayUseGoogle()) {
    const found = await fromGoogle(handle, serpApiKey, fetchImpl);
    console.info(`[Instagram] Google fallback (1 search): ${found ? "found" : "not found"}`);
    if (found) return remember({ ok: true, profile: found });
  }
  return page.kind === "error-page"
    ? remember({ ok: false, reason: "notFound", message: LOOKUP_MESSAGES.notFound(handle) })
    : { ok: false, reason: "blocked", message: LOOKUP_MESSAGES.blocked };
}
