// Production review item 11: an id for a request, even without a secure context.
import { afterEach, expect, it, vi } from "vitest";
import { z } from "zod";
import { newRequestId } from "@/lib/request-id";

afterEach(() => vi.unstubAllGlobals());

it("uses crypto.randomUUID where there is one", () => {
  expect(z.uuid().safeParse(newRequestId()).success).toBe(true);
});

it("builds a version 4 id from random bytes where there isn't", () => {
  const real = globalThis.crypto;
  vi.stubGlobal("crypto", { getRandomValues: real.getRandomValues.bind(real) });
  const ids = Array.from({ length: 200 }, newRequestId);
  for (const id of ids) {
    expect(z.uuid().safeParse(id).success, id).toBe(true);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  }
  expect(new Set(ids).size).toBe(200);
});
