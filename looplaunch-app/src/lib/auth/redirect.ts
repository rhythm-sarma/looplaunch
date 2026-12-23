/** Any address will do: it only shows whether `value` stays on the site it's opened from. */
const SITE = "http://site.invalid";

/**
 * Only allow same-site paths after login, so ?next= can't send people to another site.
 *
 * Reads the value the way a browser will, because looking at its first characters isn't enough:
 * browsers drop tabs and line breaks and read "\" as "/", so "/<tab>/evil.example" is another site.
 */
export function safeNextPath(value: string | null | undefined, fallback = "/"): string {
  if (!value?.startsWith("/") || !URL.canParse(value, SITE)) return fallback;
  const url = new URL(value, SITE);
  const path = url.pathname + url.search + url.hash;
  // "/.//evil.example" is on this site, but tidies up to "//evil.example", which isn't.
  return url.origin === SITE && !path.startsWith("//") ? path : fallback;
}
