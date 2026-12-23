/**
 * Server-side request forgery (SSRF) protection for the crawler.
 *
 * The website URL comes from the user, so before the server fetches it (or any redirect
 * it leads to) we check that it points at the public internet: http(s) only, standard
 * ports, no credentials, and a hostname that doesn't resolve to a private, loopback,
 * link-local (e.g. cloud metadata 169.254.169.254) or reserved address.
 *
 * The address is checked again as the connection is made (publicInternet below), so a hostname that
 * changes its answer in between (DNS rebinding) is refused too.
 */

import { lookup as lookupForConnection } from "node:dns";
import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { Agent, fetch as undiciFetch } from "undici";
import { ipv6Groups, wrappedIPv4 } from "../security/ipv6";

export class UnsafeUrlError extends Error {}

/** True for addresses that aren't on the public internet. */
export function isPrivateAddress(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) {
    const [a, b, c] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) || // carrier-grade NAT
      (a === 169 && b === 254) || // link-local, incl. cloud metadata
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 192 && b === 0 && (c === 0 || c === 2)) || // reserved and examples; WordPress.com is in 192.0.64-127
      (a === 198 && (b === 18 || b === 19)) || // benchmarking
      a >= 224 // multicast and reserved
    );
  }
  if (version === 6) {
    const groups = ipv6Groups(ip);
    const ipv4 = wrappedIPv4(groups);
    if (ipv4) return isPrivateAddress(ipv4);
    // Public IPv6 is all in 2000::/3, except the tunnels to other addresses: 2002:: and 2001:0-1ff::
    const [a, b] = groups;
    return a < 0x2000 || a > 0x3fff || a === 0x2002 || (a === 0x2001 && b < 0x200);
  }
  return true;
}

export async function assertPublicUrl(
  raw: string,
  resolve: (host: string) => Promise<string[]> = async (host) => (await lookup(host, { all: true, verbatim: true })).map((a) => a.address)
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new UnsafeUrlError("That isn't a valid web address.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw new UnsafeUrlError("Only http and https addresses can be read.");
  if (url.username || url.password) throw new UnsafeUrlError("Addresses with a username or password can't be read.");
  if (url.port && url.port !== "80" && url.port !== "443") throw new UnsafeUrlError("Only standard web ports can be read.");

  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host || host === "localhost" || /\.(localhost|local|internal|home\.arpa)$/.test(host)) {
    throw new UnsafeUrlError("That address isn't on the public internet.");
  }
  let addresses: string[];
  try {
    addresses = isIP(host) ? [host] : await resolve(host);
  } catch {
    throw new UnsafeUrlError("That website's address couldn't be found.");
  }
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) {
    throw new UnsafeUrlError("That address isn't on the public internet.");
  }
  return url;
}

/** Connects to public addresses only, whatever the hostname pointed at when it was first checked. */
const publicInternet = new Agent({
  connect: {
    lookup(hostname, options, callback) {
      lookupForConnection(hostname, options, (error, address, family) => {
        const found = Array.isArray(address) ? address.map((a) => a.address) : [address];
        const refused = !error && found.some(isPrivateAddress) ? new UnsafeUrlError("That address isn't on the public internet.") : null;
        callback(refused ?? error, address, family);
      });
    },
  },
});

// undici's own fetch: the one built into Node doesn't take an Agent from the package.
const publicFetch = ((url: string, init: object) => undiciFetch(url, { ...init, dispatcher: publicInternet })) as unknown as typeof fetch;

async function readCapped(res: Response, maxBytes: number): Promise<string> {
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    const room = maxBytes - total;
    if (value.byteLength >= room) {
      chunks.push(value.subarray(0, room));
      await reader.cancel();
      break;
    }
    chunks.push(value);
    total += value.byteLength;
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

/** fetch() that checks the URL and every redirect hop, and reads at most `maxBytes`. */
export async function safeFetch(
  raw: string,
  init: RequestInit & { maxRedirects?: number; maxBytes?: number; fetchImpl?: typeof fetch; resolve?: (host: string) => Promise<string[]> } = {}
): Promise<{ response: Response; url: string; body: string }> {
  const { maxRedirects = 5, maxBytes = 2_000_000, fetchImpl = publicFetch, resolve, ...requestInit } = init;
  let current = raw;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const url = await assertPublicUrl(current, resolve);
    const response = await fetchImpl(url.toString(), { ...requestInit, redirect: "manual" });
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      current = new URL(location, url).toString();
      continue;
    }
    return { response, url: url.toString(), body: await readCapped(response, maxBytes) };
  }
  throw new UnsafeUrlError("That website redirected too many times.");
}
