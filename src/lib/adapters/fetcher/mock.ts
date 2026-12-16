import { FetchError } from "./errors";
import { BLOCKED_FIXTURES, PAGE_FIXTURES } from "./fixtures";
import { MAX_BYTES, type FetchTransport } from "./live";

/** Serves saved fixture pages, with the same size limit as the live fetcher. */
export const mockFetchTransport: FetchTransport = async (url) => {
  const refused = BLOCKED_FIXTURES[url.href];
  if (refused) throw new FetchError(`The site answered with an error (${refused}).`, "status", undefined, refused);
  const fixture = PAGE_FIXTURES[url.href];
  if (!fixture) throw new FetchError("The site answered with an error (404).", "status", undefined, 404);
  const body = fixture();
  if (Buffer.byteLength(body) > MAX_BYTES) throw new FetchError("That page is too large to read.", "too_large");
  return { finalUrl: url.href, body };
};
