import type { NextConfig } from "next";

/**
 * Security headers on every page and API response.
 * - Content-Security-Policy: no other site may show Loop Launch in a frame (clickjacking), no
 *   plugins, and no <base> or form posts to other sites. Scripts and styles aren't restricted
 *   here: that needs a per-request nonce, and the pages work without one.
 * - Strict-Transport-Security: browsers only ever use HTTPS for looplaunch.co (2 years).
 * - The rest: no guessing file types, a short referrer to other sites, no camera, microphone
 *   or location access.
 */
const SECURITY_HEADERS = [
  {
    key: "Content-Security-Policy",
    value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'",
  },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), browsing-topics=()" },
];

/**
 * The pictures, video and PDF fonts in public/. Next.js sends them with "check again every time";
 * this lets browsers and Cloudflare use their copy for a day, and after that show it while
 * checking for a newer one. Their names don't change when the file does, so to swap one at once,
 * give the new file a new name. Files under /_next/ have their own rules (a year, hashed names).
 */
const PUBLIC_FILES = {
  source: "/:file((?!_next/).*\\.(?:ico|png|jpg|jpeg|webp|svg|mp4|webm|ttf|otf|woff2))",
  headers: [{ key: "Cache-Control", value: "public, max-age=86400, stale-while-revalidate=2592000" }],
};

const nextConfig: NextConfig = {
  // pdf-parse (pitch deck uploads) loads pdf.js and its worker from node_modules at run time;
  // bundling them breaks the worker path.
  serverExternalPackages: ["pdf-parse", "pdfjs-dist"],
  // The X-Powered-By header only tells attackers which framework to aim at.
  poweredByHeader: false,
  async headers() {
    // Not while developing, so a picture you replace shows straight away.
    return [{ source: "/:path*", headers: SECURITY_HEADERS }, ...(process.env.NODE_ENV === "production" ? [PUBLIC_FILES] : [])];
  },
  // The resized copies next/image makes: a day instead of four hours.
  images: { minimumCacheTTL: 86400 },
};

export default nextConfig;
