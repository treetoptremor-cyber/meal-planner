// Reading a recipe file in the browser: its lines, and the chunks they are sent in. A file of
// thousands of recipes goes up a few hundred lines at a time, so no request comes near the
// hosting limits.

export interface FileLine {
  /** 1-based: the line of the file, or the place in a JSON array. */
  line: number;
  text: string;
}

export type ChunkLine = { line: number; text: string } | { line: number; tooBig: true };

export const FILE_LIMITS = {
  /** The most one recipe may weigh. A longer line isn't sent at all. */
  lineBytes: 16 * 1024,
  linesPerChunk: 300,
  /** Of JSON, per request. Well under the 4 MB a request may be. */
  chunkBytes: 1024 * 1024,
} as const;

const encoder = new TextEncoder();
const bytesOf = (text: string) => encoder.encode(text).length;

/** The recipes of a JSON Lines file, or of a JSON array of the same objects. Blank lines are no recipes. */
export function linesOf(text: string): FileLine[] {
  const body = text.replace(/^﻿/, "");
  if (body.trimStart().startsWith("[")) {
    try {
      const all: unknown = JSON.parse(body);
      if (Array.isArray(all)) return all.map((entry, index) => ({ line: index + 1, text: JSON.stringify(entry) }));
    } catch {
      // Not one array after all: read it line by line, and each bad line is reported.
    }
  }
  const lines: FileLine[] = [];
  body.split(/\r\n|\n|\r/).forEach((raw, index) => {
    if (raw.trim()) lines.push({ line: index + 1, text: raw });
  });
  return lines;
}

/** The lines as the requests that will carry them. */
export function chunksOf(lines: readonly FileLine[]): ChunkLine[][] {
  const chunks: ChunkLine[][] = [];
  let size = 0;
  for (const { line, text } of lines) {
    const entry: ChunkLine = bytesOf(text) > FILE_LIMITS.lineBytes ? { line, tooBig: true } : { line, text };
    const bytes = bytesOf(JSON.stringify(entry)) + 1;
    let last = chunks.at(-1);
    if (!last || last.length >= FILE_LIMITS.linesPerChunk || size + bytes > FILE_LIMITS.chunkBytes) {
      chunks.push((last = []));
      size = 0;
    }
    last.push(entry);
    size += bytes;
  }
  return chunks;
}
