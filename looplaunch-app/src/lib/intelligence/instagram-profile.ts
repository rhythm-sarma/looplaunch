/**
 * Reading an Instagram profile from its username, for the Content tab's profile score: the handle
 * Loopy read off the founder's screenshot checked, and Instagram's own public page read into a name, bio and
 * counts. The fetching is in instagram-lookup.ts (server only); this file has no I/O, so the page
 * shares the handle rules and the tests run on real, trimmed pages (__tests__/fixtures/instagram-*).
 *
 * What works today (checked 22 Dec 2026 from a home connection):
 * - Instagram's profile page answers a plain, honest client (no browser disguise) with its link
 *   preview tags: og:title "Nike (@nike) • Instagram photos and videos", og:image (the 150 px
 *   picture) and a description "289M Followers, 273 Following, 1,684 Posts - Nike (@nike) on
 *   Instagram: "Just Do It."". That's the whole bio, the name and the counts.
 * - The old JSON (api/v1/users/web_profile_info) answers 404 for everyone logged out now.
 * - A missing account gets the same error page Instagram shows when it won't show a real one to
 *   a visitor, so "not found" can never be certain: the wording says "couldn't find", never "doesn't exist".
 */

/** A public profile as the "Is this you?" card shows it. */
export interface InstagramProfile {
  /** Lower case, without the @ */
  username: string;
  fullName?: string;
  bio?: string;
  /** As Instagram writes them: "2M", "3,025" */
  followers?: string;
  following?: string;
  posts?: string;
  /** The 150 px picture as a small data: URL. Instagram's picture links expire within days. */
  picture?: string;
  /** "instagram": its own page; "google": Google's copy of it, when Instagram wouldn't answer */
  from: "instagram" | "google";
}

/** What Instagram allows in a username: letters, numbers, dots and underscores, up to 30. */
const HANDLE = /^[a-z0-9._]{1,30}$/;
/** Instagram paths that aren't profiles */
const NOT_PROFILES = new Set(["p", "reel", "reels", "tv", "stories", "explore", "accounts", "direct", "about", "legal", "developer", "web", "api"]);

/**
 * The handle in what the founder typed: "nike", "@nike", "instagram.com/nike" or a full link like
 * "https://www.instagram.com/nike/?hl=en". Null when it can't be a username (or is a link to a post).
 */
export function normaliseHandle(input: unknown): string | null {
  if (typeof input !== "string") return null;
  let s = input.trim();
  if (!s || /\s/.test(s)) return null;
  const link = s.match(/^(?:https?:\/\/)?(?:(?:www|m)\.)?(?:instagram\.com|instagr\.am)(\/[^?#]*)?(?:[?#].*)?$/i);
  if (link) {
    const segments = (link[1] ?? "").split("/").filter(Boolean);
    if (segments.length !== 1 || NOT_PROFILES.has(segments[0].toLowerCase())) return null;
    s = segments[0];
  }
  s = s.replace(/^@+/, "").toLowerCase();
  if (!HANDLE.test(s) || s.endsWith(".") || s.includes("..")) return null;
  return s;
}

/** A handle Loopy read off a screenshot, if it's a real one. */
export function handleFrom(raw: unknown): string | undefined {
  return normaliseHandle(raw) ?? undefined;
}

/**
 * Words a model writes when it can't read a username, and "instagram", the app's own logo above a
 * profile on the web. None of them is the founder's handle, so they count as "couldn't read one".
 */
const NOT_A_READ = new Set(["null", "none", "undefined", "unknown", "username", "instagram", "notvisible", "not_visible"]);

/**
 * What the screenshot reader (gemini.ts readInstagramHandle) answered, checked: the account's
 * handle if it's a real one, and its display name if one was read.
 */
export function cleanHandleRead(raw: unknown): { username?: string; fullName?: string } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const reply = raw as Record<string, unknown>;
  const username = handleFrom(reply.username);
  const name = typeof reply.name === "string" ? reply.name.replace(/\s+/g, " ").trim().slice(0, 64).trim() : "";
  const fullName = name && !NOT_A_READ.has(name.toLowerCase()) ? name : undefined;
  return {
    ...(username && !NOT_A_READ.has(username) ? { username } : {}),
    ...(fullName ? { fullName } : {}),
  };
}

const NAMED: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };

/** Instagram's tags write "@" as &#064;, emoji as &#x1f30e; and so on. */
export function decodeEntities(text: string): string {
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, code: string) => {
    if (code[0] === "#") {
      const n = code[1] === "x" || code[1] === "X" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) && n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : whole;
    }
    return NAMED[code.toLowerCase()] ?? whole;
  });
}

/** The page's <meta> tags by property or name, decoded. Attribute order varies, so it's read per tag. */
function metaTags(html: string): Map<string, string> {
  const tags = new Map<string, string>();
  for (const [tag] of html.matchAll(/<meta\s[^>]*>/gi)) {
    const attrs = new Map<string, string>();
    for (const [, name, value] of tag.matchAll(/([a-z:_-]+)\s*=\s*"([^"]*)"/gi)) attrs.set(name.toLowerCase(), value);
    const key = attrs.get("property") ?? attrs.get("name");
    const content = attrs.get("content");
    if (key && content !== undefined && !tags.has(key)) tags.set(key, decodeEntities(content));
  }
  return tags;
}

const COUNT = "([\\d][\\d.,]*\\s?[KMB]?)";
const count = (text: string, word: string) => text.match(new RegExp(`${COUNT}\\s+${word}`, "i"))?.[1].replace(/\s/g, "");
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The name, bio and counts in Instagram's own wording (the page's tags, or Google's copy of them):
 * a title "Nike (@nike) • …" and a description "289M Followers, … - Nike (@nike) on Instagram: "bio"".
 */
export function readProfileText(handle: string, title: string, description: string): Omit<InstagramProfile, "from" | "picture"> | null {
  const at = new RegExp(`\\(@${escape(handle)}\\)`, "i");
  const named = title.match(new RegExp(`^(.*?)\\s*\\(@${escape(handle)}\\)`, "i")) ?? description.match(new RegExp(`-\\s*([^-]*?)\\s*\\(@${escape(handle)}\\)\\s+on Instagram`, "i"));
  const mentions = at.test(title) || at.test(description) || new RegExp(`@${escape(handle)}\\s+on Instagram`, "i").test(description);
  if (!mentions) return null; // someone else's page, or not a profile at all
  const quoted = description.match(/on Instagram:\s*["“]([\s\S]*)["”]\s*$/i);
  const followers = count(description, "Followers?");
  const following = count(description, "Following");
  const posts = count(description, "Posts?");
  const tidy = (s: string | undefined) => s?.replace(/\r/g, "").trim() || undefined;
  return {
    username: handle,
    fullName: tidy(named?.[1])?.slice(0, 64),
    bio: tidy(quoted?.[1])?.slice(0, 300),
    followers,
    following,
    posts,
  };
}

/** What Instagram's page said: the profile, a page it wouldn't show (missing, or hidden from us), or nothing usable. */
export type PageReading =
  | { kind: "profile"; profile: Omit<InstagramProfile, "from" | "picture">; pictureUrl?: string }
  | { kind: "error-page" }
  | { kind: "unreadable" };

/** Reads Instagram's profile page (only its head is needed). */
export function readProfilePage(html: string, handle: string): PageReading {
  const tags = metaTags(html);
  const title = tags.get("og:title") ?? "";
  const description = tags.get("description") ?? tags.get("og:description") ?? "";
  if (title || description) {
    const url = tags.get("og:url");
    if (url && !new RegExp(`^https://(www\\.)?instagram\\.com/${escape(handle)}/?$`, "i").test(url)) return { kind: "unreadable" };
    const profile = readProfileText(handle, title, description);
    if (profile) return { kind: "profile", profile, pictureUrl: tags.get("og:image") };
  }
  if (/"pageID":"httpErrorPage"/.test(html)) return { kind: "error-page" };
  return { kind: "unreadable" };
}

/** Enough of the page has arrived to stop reading it: the description tag, or the page's route. */
export function pageHasEnough(html: string): boolean {
  return /<meta\s[^>]*name="description"[^>]*>/i.test(html) || /"polarisRouteConfig":\{"pageID":"[a-zA-Z]+"/.test(html);
}

/** The profile in Google's results for it (SerpApi's organic results), when Instagram wouldn't answer. */
export function readSearchResults(results: { title: string; link: string; snippet?: string }[], handle: string): Omit<InstagramProfile, "from" | "picture"> | null {
  const page = new RegExp(`^https?://(?:www\\.)?instagram\\.com/${escape(handle)}/?(?:[?#].*)?$`, "i");
  for (const r of results) {
    if (!page.test(r.link)) continue;
    const profile = readProfileText(handle, decodeEntities(r.title), decodeEntities(r.snippet ?? ""));
    if (profile) return profile;
  }
  return null;
}

/** The profile as written into the scoring prompt. */
export function profileAsText(p: InstagramProfile): string {
  const counts = [p.followers && `${p.followers} followers`, p.following && `${p.following} following`, p.posts && `${p.posts} posts`].filter(Boolean).join(", ");
  return [
    `Username: @${p.username}`,
    `Name field: ${p.fullName || "(empty)"}`,
    `Bio: ${p.bio || "(empty)"}`,
    counts && `Counts: ${counts}`,
  ]
    .filter(Boolean)
    .join("\n");
}

/** A data: URL's type and base64, for sending the picture along with the scoring call. */
export function inlineImage(dataUrl: string | undefined): { mimeType: string; data: string } | undefined {
  const m = dataUrl?.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  return m ? { mimeType: m[1], data: m[2] } : undefined;
}
