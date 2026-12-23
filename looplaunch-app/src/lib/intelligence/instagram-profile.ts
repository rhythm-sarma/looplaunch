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
 *
 * From a data centre (Render) Instagram usually refuses, and Google's copy has the name and counts
 * (often days old) but no bio or picture. So the screenshot read also takes the bio, link, counts and
 * where the photo is, and those win (mergeProfile); the page cuts the photo out itself (photoCrop).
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
  /** The link under the bio, as written ("example.com/shop"). Only a screenshot shows it. */
  link?: string;
  /** The 150 px picture as a small data: URL. Instagram's picture links expire within days. */
  picture?: string;
  /** "instagram": its own page; "google": Google's copy of it, when Instagram wouldn't answer */
  from: "instagram" | "google";
}

/**
 * Where the profile photo is in one of the images the page sent for reading: Gemini's box_2d,
 * [ymin, xmin, ymax, xmax] in thousandths of that image.
 */
export interface PhotoBox {
  /** Which image, counted from 0 */
  image: number;
  box: [number, number, number, number];
}

/** What the screenshot shows besides the username, checked. A part is missing when it couldn't be read. */
export interface ScreenDetails {
  fullName?: string;
  /** Line breaks kept */
  bio?: string;
  link?: string;
  /** As written on the screenshot: "2,392", "234K" */
  posts?: string;
  followers?: string;
  following?: string;
  photo?: PhotoBox;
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

/** A model's words for "there isn't one" or "couldn't read it", in a bio or link, once spaces and marks are gone. */
const NO_TEXT = new Set(["null", "none", "undefined", "unknown", "na", "nobio", "nolink", "empty", "notvisible"]);
const saysNothing = (text: string) => NO_TEXT.has(text.toLowerCase().replace(/[^a-z]/g, ""));

const BIO_MAX = 300;
const LINK_MAX = 100;
/** Thousandths: a box under 2% of the image either way is a speck, not a profile photo */
const BOX_MIN = 20;

/** The bio as written: line breaks kept, spaces tidied, Instagram's "… more" dropped. */
function cleanBio(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/[ \t]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/\s*(?:\.\.\.|…)\s*more$/i, "…")
    .trim();
  if (!text || saysNothing(text)) return undefined;
  return text.length > BIO_MAX ? `${text.slice(0, BIO_MAX).trimEnd()}…` : text;
}

/** The link under the bio: one line that looks like an address ("shop.in", "linktr.ee/shop and 1 more"). Shown as text, never opened. */
function cleanLink(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const text = value.replace(/\s+/g, " ").trim().replace(/^https?:\/\//i, "");
  if (!text || text.length > LINK_MAX || saysNothing(text) || !/[a-z0-9-]\.[a-z]{2,}/i.test(text)) return undefined;
  return text;
}

/** A count as Instagram writes it: "2,392", "234K", "1.2M". A plain number is taken as it is. */
function cleanCount(value: unknown): string | undefined {
  const text =
    typeof value === "number" ? (Number.isInteger(value) && value >= 0 ? String(value) : "") : typeof value === "string" ? value.replace(/\s+/g, "").toUpperCase() : "";
  return /^\d[\d.,]{0,11}[KMB]?$/.test(text) ? text : undefined;
}

/**
 * Where the profile photo is: Gemini's box_2d ([ymin, xmin, ymax, xmax], 0 to 1000) and which image
 * (1 or 2, as the model counts). Undefined when it's out of range, back to front, a speck, or in an
 * image that wasn't sent. Whether it's square needs the image's size: see photoCrop.
 */
function cleanPhotoBox(value: unknown, imageCount: number): PhotoBox | undefined {
  if (!value || typeof value !== "object") return undefined;
  const photo = (Array.isArray(value) ? { box_2d: value } : value) as Record<string, unknown>;
  const box = photo.box_2d ?? photo.box;
  if (!Array.isArray(box) || box.length !== 4 || !box.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1000)) return undefined;
  const [ymin, xmin, ymax, xmax] = (box as number[]).map(Math.round);
  if (ymax - ymin < BOX_MIN || xmax - xmin < BOX_MIN) return undefined;
  const image = photo.image ?? 1;
  if (typeof image !== "number" || !Number.isInteger(image) || image < 1 || image > imageCount) return undefined;
  return { image: image - 1, box: [ymin, xmin, ymax, xmax] };
}

/**
 * What the screenshot reader (gemini.ts readInstagramHandle) answered, checked: the account's
 * handle if it's a real one, and whatever else of the profile was read (name, bio, link, counts,
 * where the photo is). `imageCount` is how many images were sent, for the photo's "which image".
 */
export function cleanHandleRead(raw: unknown, imageCount = 1): { username?: string } & ScreenDetails {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const reply = raw as Record<string, unknown>;
  const username = handleFrom(reply.username);
  const name = typeof reply.name === "string" ? reply.name.replace(/\s+/g, " ").trim().slice(0, 64).trim() : "";
  const fullName = name && !NOT_A_READ.has(name.toLowerCase()) ? name : undefined;
  const details: ScreenDetails = {
    fullName,
    bio: cleanBio(reply.bio),
    link: cleanLink(reply.link),
    posts: cleanCount(reply.posts),
    followers: cleanCount(reply.followers),
    following: cleanCount(reply.following),
    photo: cleanPhotoBox(reply.photo, imageCount),
  };
  return {
    ...(username && !NOT_A_READ.has(username) ? { username } : {}),
    ...Object.fromEntries(Object.entries(details).filter(([, v]) => v !== undefined)),
  };
}

/** Pixels: smaller than this, a cut-out photo would be a blur */
const PHOTO_MIN_PX = 40;

/**
 * The square to cut the profile photo from, in pixels of the image it was found in. A little inside
 * the box, so the circle's edge and any story ring stay out. Null when the box isn't roughly square
 * (a profile photo is a circle) or is too small to show.
 */
export function photoCrop(box: PhotoBox["box"], width: number, height: number): { x: number; y: number; size: number } | null {
  if (!(width > 0 && height > 0)) return null;
  const [ymin, xmin, ymax, xmax] = box;
  const x0 = (xmin / 1000) * width;
  const x1 = (xmax / 1000) * width;
  const y0 = (ymin / 1000) * height;
  const y1 = (ymax / 1000) * height;
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < PHOTO_MIN_PX || h < PHOTO_MIN_PX || w / h < 0.8 || w / h > 1.25) return null;
  const size = Math.min(w, h, width, height) * 0.9;
  const x = Math.min(Math.max((x0 + x1) / 2 - size / 2, 0), width - size);
  const y = Math.min(Math.max((y0 + y1) / 2 - size / 2, 0), height - size);
  return { x: Math.round(x), y: Math.round(y), size: Math.round(size) };
}

/** Where a detail on the "Is this you?" card came from */
export type DetailSource = "screenshot" | "instagram" | "google";

/** The profile as the "Is this you?" card shows it: the screenshot first, the looked-up copy only for what it didn't show. */
export interface MergedProfile extends Omit<InstagramProfile, "from"> {
  /** Why no bio shows: "empty" when Instagram's own page has none, "unknown" when it couldn't be read */
  noBio?: "empty" | "unknown";
  /** Where the details shown came from, the screenshot first */
  sources: DetailSource[];
  /** Some counts are Google's copy, which can be days old */
  oldCounts: boolean;
}

/**
 * The screenshot's details win; Instagram's page or Google's copy fill only the gaps. Google's
 * counts are days old, so none of them shows once the screenshot has any (no fresh and stale
 * numbers side by side). `picture` is the photo cut out of the screenshot, when there is one.
 */
export function mergeProfile(username: string, seen: ScreenDetails = {}, found?: InstagramProfile, picture?: string): MergedProfile {
  const used = new Set<DetailSource>();
  const pick = (mine: string | undefined, theirs: string | undefined) => {
    if (mine) used.add("screenshot");
    else if (theirs && found) used.add(found.from);
    return mine || theirs || undefined;
  };
  const seenCounts = Boolean(seen.posts || seen.followers || seen.following);
  const counts = found && !(found.from === "google" && seenCounts) ? found : undefined;
  const bio = pick(seen.bio, found?.bio);
  return {
    username,
    fullName: pick(seen.fullName, found?.fullName),
    bio,
    link: pick(seen.link, found?.link),
    posts: pick(seen.posts, counts?.posts),
    followers: pick(seen.followers, counts?.followers),
    following: pick(seen.following, counts?.following),
    picture: pick(picture, found?.picture),
    noBio: bio ? undefined : found?.from === "instagram" ? "empty" : "unknown",
    sources: (["screenshot", "instagram", "google"] as const).filter((s) => used.has(s)),
    oldCounts: !seenCounts && found?.from === "google" && Boolean(found.posts || found.followers || found.following),
  };
}

const SOURCE_NAMES: Record<DetailSource, string> = { screenshot: "your screenshot", instagram: "Instagram", google: "Google's copy of your profile" };

/** The card's small note on where its details came from. The username always comes off the screenshot. */
export function whereFrom(profile: Pick<MergedProfile, "sources" | "oldCounts">, problem?: "notFound" | "blocked"): string {
  const sources = profile.sources.length ? profile.sources : (["screenshot"] as const);
  return [
    `From ${sources.map((s) => SOURCE_NAMES[s]).join(" and ")}.`,
    profile.oldCounts && "The numbers may be a few days old.",
    problem === "notFound" && "Instagram didn't show us this username, so check it's right.",
  ]
    .filter(Boolean)
    .join(" ");
}

/** The looked-up profile with what the screenshot showed on top, as the scoring call gets it. */
export function profileForScoring(found: InstagramProfile, seen?: ScreenDetails): InstagramProfile {
  const m = mergeProfile(found.username, seen, found);
  return {
    username: found.username,
    fullName: m.fullName,
    bio: m.bio,
    link: m.link,
    posts: m.posts,
    followers: m.followers,
    following: m.following,
    picture: found.picture,
    from: found.from,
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
    // Google's copy often leaves the bio out: missing there isn't the same as empty
    `Bio: ${p.bio || (p.from === "google" ? "(not known)" : "(empty)")}`,
    p.link && `Link: ${p.link}`,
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
