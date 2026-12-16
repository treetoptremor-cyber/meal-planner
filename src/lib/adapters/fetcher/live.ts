import { lookup as dnsLookup } from "node:dns/promises";
import http, { type IncomingMessage } from "node:http";
import https from "node:https";
import type { LookupFunction } from "node:net";
import { pipeline } from "node:stream";
import { createBrotliDecompress, createGunzip, createInflate } from "node:zlib";
import { FetchError } from "./errors";
import { isPublicAddress, parseSafeUrl } from "./safe-url";

export const MAX_BYTES = 2 * 1024 * 1024;
export const TIMEOUT_MS = 10_000;
const MAX_REDIRECTS = 5;

export interface RawPage {
  finalUrl: string;
  body: string;
}

export type FetchTransport = (url: URL) => Promise<RawPage>;

/** Overridable only so tests can exercise the limits against a local server. */
export interface FetchLimits {
  maxBytes?: number;
  timeoutMs?: number;
  checkUrl?: (raw: string) => URL;
  isAllowedAddress?: (address: string) => boolean;
  resolve?: (hostname: string) => Promise<{ address: string; family: number }[]>;
}

const tooLarge = () => new FetchError("That page is too large to read.", "too_large");

export function createLiveTransport(limits: FetchLimits = {}): FetchTransport {
  const {
    maxBytes = MAX_BYTES,
    timeoutMs = TIMEOUT_MS,
    checkUrl = parseSafeUrl,
    isAllowedAddress = isPublicAddress,
    resolve = (hostname: string) => dnsLookup(hostname, { all: true }),
  } = limits;

  // Resolves and checks in one step, so the socket connects to an address that was checked.
  const guardedLookup: LookupFunction = (hostname, options, callback) => {
    resolve(hostname).then(
      (addresses) => {
        if (!addresses.length || !addresses.every((entry) => isAllowedAddress(entry.address))) {
          callback(new FetchError("That address can't be fetched.", "blocked"), "", 4);
        } else if (options.all) {
          callback(null, addresses);
        } else {
          callback(null, addresses[0].address, addresses[0].family);
        }
      },
      (error: NodeJS.ErrnoException) => callback(error, "", 4),
    );
  };

  function request(url: URL, signal: AbortSignal): Promise<IncomingMessage> {
    return new Promise((resolvePromise, reject) => {
      const client = url.protocol === "https:" ? https : http;
      client
        .get(
          url,
          {
            signal,
            lookup: guardedLookup,
            agent: false,
            headers: {
              "User-Agent": "MealPlanner/0.1 (personal recipe saver)",
              Accept: "text/html,application/xhtml+xml",
              "Accept-Encoding": "identity",
            },
          },
          resolvePromise,
        )
        .on("error", reject);
    });
  }

  async function readBody(response: IncomingMessage, signal: AbortSignal): Promise<Buffer> {
    if (Number(response.headers["content-length"] ?? 0) > maxBytes) throw tooLarge();
    const encoding = response.headers["content-encoding"];
    const decoder =
      encoding === "gzip" ? createGunzip() : encoding === "br" ? createBrotliDecompress() : encoding === "deflate" ? createInflate() : null;
    // pipeline() forwards errors and aborts from the socket to the decoder.
    const stream = decoder ? pipeline(response, decoder, () => {}) : response;
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      signal.throwIfAborted();
      size += (chunk as Buffer).length;
      if (size > maxBytes) throw tooLarge();
      chunks.push(chunk as Buffer);
    }
    return Buffer.concat(chunks);
  }

  return async (start) => {
    const signal = AbortSignal.timeout(timeoutMs);
    let url = start;
    let response: IncomingMessage | undefined;
    try {
      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        url = checkUrl(url.href); // every redirect target is checked again
        response = await request(url, signal);
        const status = response.statusCode ?? 0;
        if (status >= 300 && status < 400 && response.headers.location) {
          response.destroy();
          url = new URL(response.headers.location, url);
          continue;
        }
        if (status < 200 || status >= 300) {
          throw new FetchError(`The site answered with an error (${status}).`, "status", undefined, status);
        }
        const contentType = response.headers["content-type"] ?? "text/html";
        if (!/^(text\/html|application\/xhtml\+xml|text\/plain)\b/i.test(contentType)) {
          throw new FetchError("That link isn't a web page.", "content_type");
        }
        const bytes = await readBody(response, signal);
        let decoder: TextDecoder;
        try {
          decoder = new TextDecoder(/charset=["']?([\w-]+)/i.exec(contentType)?.[1] ?? "utf-8");
        } catch {
          decoder = new TextDecoder();
        }
        return { finalUrl: url.href, body: decoder.decode(bytes) };
      }
      throw new FetchError("That link redirects too many times.", "network");
    } catch (error) {
      if (error instanceof FetchError) throw error;
      if (signal.aborted) throw new FetchError("The site took too long to answer.", "timeout", { cause: error });
      throw new FetchError("Couldn't reach that site.", "network", { cause: error });
    } finally {
      response?.destroy();
    }
  };
}
