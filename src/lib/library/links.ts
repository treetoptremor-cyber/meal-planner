// Turns pasted text into the links to read, each in one standard spelling.
import { FetchError } from "@/lib/adapters/fetcher/errors";
import { parseSafeUrl } from "@/lib/adapters/fetcher/safe-url";

export type Link =
  | { kind: "blog"; url: string }
  /** `videoId` is null for YouTube pages that are not a single video. */
  | { kind: "youtube"; url: string; videoId: string | null };

const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:\S+$/i;
const BARE_ADDRESS = /^(?:(?:[\p{L}\p{N}-]+\.)+\p{L}{2,}|(?:\d{1,3}\.){3}\d{1,3}|localhost)(?::\d+)?(?:[/?#]\S*)?$/iu;

/** The words of the text that are meant as links, in order. */
export function findLinks(text: string): string[] {
  const words = text
    .split(/\s+/)
    // Punctuation and brackets around a pasted link are not part of it.
    .map((word) => word.replace(/^[<("'[]+|[>"',;.!]+$/g, ""))
    // A closing bracket belongs to the link only if the link also opens one.
    .map((word) => (word.endsWith(")") && !word.includes("(") ? word.slice(0, -1) : word))
    .map((word) => (word.endsWith("]") && !word.includes("[") ? word.slice(0, -1) : word));
  return [...new Set(words.filter((word) => HAS_SCHEME.test(word) || BARE_ADDRESS.test(word)))];
}

const TRACKING = /^(utm_\w+|fbclid|gclid|mc_cid|mc_eid|igshid)$/i;
const YOUTUBE_HOSTS = /^((www|m|music)\.)?youtube\.com$|^(www\.)?youtube-nocookie\.com$|^youtu\.be$/;
const VIDEO_ID = /^[A-Za-z0-9_-]{6,20}$/;
/** The database can't keep much longer addresses unique, and real links are far shorter. */
const MAX_URL = 2000;

function videoIdOf(url: URL): string | null {
  const [first, second] = url.pathname.split("/").filter(Boolean);
  const id =
    url.hostname === "youtu.be"
      ? first
      : first === "watch"
        ? url.searchParams.get("v")
        : ["shorts", "embed", "live", "v"].includes(first)
          ? second
          : null;
  return id && VIDEO_ID.test(id) ? id : null;
}

/** Throws `FetchError` for addresses the app refuses to fetch. */
export function readLink(raw: string): Link {
  // "localhost:3000" also looks like it starts with a scheme, so bare addresses are checked first.
  const url = parseSafeUrl(BARE_ADDRESS.test(raw) ? `https://${raw}` : raw);
  if (YOUTUBE_HOSTS.test(url.hostname)) {
    const videoId = videoIdOf(url);
    return { kind: "youtube", videoId, url: videoId ? `https://www.youtube.com/watch?v=${videoId}` : url.href };
  }
  const tracking = [...url.searchParams.keys()].filter((key) => TRACKING.test(key));
  for (const key of tracking) url.searchParams.delete(key);
  if (url.href.length > MAX_URL) throw new FetchError("That link is too long.", "blocked");
  return { kind: "blog", url: url.href };
}

/**
 * The link in one spelling for telling whether two are the same recipe: https, lowercase host,
 * and no query, fragment or trailing slash. A link to a site's front page keeps its query, which
 * is all that tells its recipes apart (?p=123). The backfill in drizzle/0014_phase11.sql matches.
 */
export function normalizeLink(href: string): string {
  const link = readLink(href);
  if (link.kind === "youtube" && link.videoId) return link.url;
  const url = new URL(link.url);
  url.hash = "";
  if (url.pathname !== "/" || !url.search) url.search = "";
  return url.href.replace(/^http:\/\//, "https://").replace(/\/+$/, "");
}
