// A library of thousands of imported recipes makes an answer bigger than the host allows in
// one piece (4.5 MB), so a big answer goes out as a stream.
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/server", () => ({
  sessionUserId: async () => 1,
  unauthorized: () => new Response(null, { status: 401 }),
}));

import { apiRoute } from "@/lib/api";

const ask = (value: unknown) => apiRoute(async () => value)(new Request("http://localhost/api/test"), {});

describe("an API answer", () => {
  it("is plain JSON when it is small", async () => {
    const response = await ask({ cards: [1, 2, 3] });
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(await response.json()).toEqual({ cards: [1, 2, 3] });
  });

  it("is streamed in pieces when it is big, and reads back whole", async () => {
    const value = {
      cards: Array.from({ length: 6000 }, (_, id) => ({ id, title: `Crème brûlée ${id}`, terms: "x".repeat(900) })),
    };
    const response = await ask(value);
    expect(response.headers.get("content-type")).toBe("application/json");
    expect(response.headers.get("cache-control")).toBe("no-store");
    const reader = response.body!.getReader();
    const pieces: Uint8Array[] = [];
    for (let next = await reader.read(); !next.done; next = await reader.read()) pieces.push(next.value);
    expect(pieces.reduce((total, piece) => total + piece.byteLength, 0)).toBeGreaterThan(4.5 * 1024 * 1024);
    expect(pieces.length).toBeGreaterThan(10);
    expect(Math.max(...pieces.map((piece) => piece.byteLength))).toBeLessThanOrEqual(256 * 1024);
    expect(JSON.parse(Buffer.concat(pieces).toString("utf8"))).toEqual(value);
  });
});
