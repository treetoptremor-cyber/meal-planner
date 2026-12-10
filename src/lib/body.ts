// Request bodies are read with a ceiling, counting the bytes themselves: a sender can leave
// out or misstate Content-Length.

/**
 * The body, or null if it is over `maxBytes`. Past that point nothing is kept, though the
 * rest is still read, so the sender gets the answer. (Vercel itself stops at 4.5 MB.)
 */
export async function readCapped(request: Request, maxBytes: number): Promise<Uint8Array<ArrayBuffer> | null> {
  if (Number(request.headers.get("content-length")) > maxBytes) return null;
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) chunks.length = 0;
    else chunks.push(value);
  }
  if (size > maxBytes) return null;
  const body = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    body.set(chunk, at);
    at += chunk.byteLength;
  }
  return body;
}

/** Parses bytes already read as the form the request said they were. Throws if they aren't one. */
export const formFrom = (request: Request, body: Uint8Array<ArrayBuffer>): Promise<FormData> =>
  new Response(body, { headers: { "content-type": request.headers.get("content-type") ?? "" } }).formData();
