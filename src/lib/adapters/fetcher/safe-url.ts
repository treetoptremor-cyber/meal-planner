import { BlockList, isIP } from "node:net";
import { FetchError } from "./errors";

// Server-side request forgery guard: only public http(s) addresses may be fetched.

const blockedV4 = new BlockList();
for (const [address, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16], // link-local, including cloud metadata
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.0.2.0", 24],
  ["192.88.99.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["198.51.100.0", 24],
  ["203.0.113.0", 24],
  ["224.0.0.0", 4],
  ["240.0.0.0", 4],
] as const) {
  blockedV4.addSubnet(address, prefix, "ipv4");
}

// For IPv6 only global unicast is allowed, minus its special-purpose ranges. That
// excludes loopback, link-local, unique-local, multicast, IPv4-mapped and NAT64.
const globalV6 = new BlockList();
globalV6.addSubnet("2000::", 3, "ipv6");
const blockedV6 = new BlockList();
for (const [address, prefix] of [
  ["2001::", 23],
  ["2001:db8::", 32],
  ["2002::", 16],
  ["3fff::", 20],
] as const) {
  blockedV6.addSubnet(address, prefix, "ipv6");
}

export function isPublicAddress(address: string): boolean {
  const family = isIP(address);
  if (family === 4) return !blockedV4.check(address, "ipv4");
  if (family === 6) return globalV6.check(address, "ipv6") && !blockedV6.check(address, "ipv6");
  return false;
}

const blocked = (message = "That address can't be fetched.") => new FetchError(message, "blocked");

/** Checks everything that can be checked without DNS. Resolved addresses are checked on connect. */
export function parseSafeUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw blocked("That doesn't look like a web link.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") throw blocked("Only http and https links work.");
  if (url.username || url.password) throw blocked();

  // The URL parser has already turned forms like http://2130706433 into dotted IPv4.
  const host = url.hostname.replace(/^\[|\]$/g, "").replace(/\.+$/, "").toLowerCase();
  if (isIP(host)) {
    if (!isPublicAddress(host)) throw blocked();
  } else if (!host.includes(".") || /(^|\.)(localhost|local|internal|home\.arpa)$/.test(host)) {
    throw blocked();
  }
  url.hash = "";
  return url;
}
