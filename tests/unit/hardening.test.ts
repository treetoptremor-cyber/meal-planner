// Phase 8: rate limits, size limits, auth inside every handler, and planning progress.
import { readdirSync } from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";
import nextConfig from "../../next.config";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as quickLog } from "@/app/api/intake/route";
import { POST as addToLibrary } from "@/app/api/library/route";
import { POST as parsePantryRoute } from "@/app/api/pantry/parse/route";
import { POST as planRoute } from "@/app/api/plan/route";
import { AiError, AiRateLimitError, getAi, mockAi } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { MAX_JSON_BYTES, readBody } from "@/lib/api";
import { LOGIN_OVERALL, LOGIN_PER_ADDRESS, takeLoginAttempt } from "@/lib/auth/login-limit";
import { createSessionToken } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import {
  aiCalls,
  apiCache,
  ingredientFoods,
  intakeLogs,
  libraryCards,
  pantryItems,
  people,
  planMeals,
  plans,
  rateLimits,
  settings,
  shoppingItems,
} from "@/lib/db/schema";
import { newPersonBody, newRuleBody } from "@/lib/household/validation";
import { addPerson } from "@/lib/household/store";
import { PROGRESS_TYPE, type ProgressLine } from "@/lib/progress";
import { releaseSlot, takeSlot } from "@/lib/rate-limit";

const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const WEEK = "2026-12-14";

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.stubEnv("APP_PASSWORD", "unit-test-password");
  vi.stubEnv("SESSION_SECRET", "unit-test-session-secret-value");
  session.token = createSessionToken();
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [
    intakeLogs,
    shoppingItems,
    planMeals,
    plans,
    apiCache,
    aiCalls,
    ingredientFoods,
    libraryCards,
    pantryItems,
    people,
    settings,
    rateLimits,
  ]) {
    await db.delete(table);
  }
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

const json = (url: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost${url}`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });

const ask = (input: string) =>
  getAi().generate({
    purpose: "smoke",
    promptVersion: "1",
    schema: z.object({ ok: z.boolean() }),
    instructions: "Reply with ok set to true.",
    input,
  });

describe("the counter", () => {
  const limit = { bucket: "test", max: 3, windowMs: 60_000 };

  it("allows `max` in a window, then says how long to wait", async () => {
    const db = await getDb();
    const at = 120_000 + 15_000;
    for (let use = 0; use < 3; use++) expect((await takeSlot(db, limit, at)).ok).toBe(true);
    expect(await takeSlot(db, limit, at)).toEqual({ ok: false, retryAfterSeconds: 45 });
    expect((await takeSlot(db, limit, 180_000)).ok).toBe(true);
    // Old windows are cleared out.
    expect(await db.select().from(rateLimits)).toHaveLength(1);
  });

  it("clears out buckets that are never used again", async () => {
    const db = await getDb();
    await takeSlot(db, { ...limit, bucket: "once" }, 0);
    await takeSlot(db, limit, 3 * 24 * 60 * 60_000);
    expect((await db.select().from(rateLimits)).map((row) => row.bucket)).toEqual(["test"]);
  });

  it("holds when requests arrive together", async () => {
    const db = await getDb();
    const results = await Promise.all(Array.from({ length: 12 }, () => takeSlot(db, limit, 0)));
    expect(results.filter((result) => result.ok)).toHaveLength(3);
  });

  it("gives a use back", async () => {
    const db = await getDb();
    for (let use = 0; use < 3; use++) await takeSlot(db, limit, 0);
    await releaseSlot(db, limit, 0);
    expect((await takeSlot(db, limit, 0)).ok).toBe(true);
  });
});

describe("the AI rate limit", () => {
  beforeEach(() => {
    vi.stubEnv("AI_LIMIT_PER_MINUTE", "2");
    // Away from the end of a minute, so a window doesn't turn over mid-test.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-10T12:00:10Z"));
  });

  it("stops the third call in a minute, without calling the AI; cached answers are free", async () => {
    await ask("one");
    await ask("two");
    await expect(ask("three")).rejects.toBeInstanceOf(AiRateLimitError);
    await expect(ask("three")).rejects.toBeInstanceOf(AiError);
    expect(callCounters.ai.count()).toBe(2);
    await expect(ask("one")).resolves.toEqual({ ok: true });
    vi.setSystemTime(new Date("2026-12-10T12:01:00Z"));
    await expect(ask("three")).resolves.toEqual({ ok: true });
    expect(callCounters.ai.count()).toBe(3);
  });

  it("has a daily ceiling too", async () => {
    vi.stubEnv("AI_LIMIT_PER_MINUTE", "100");
    vi.stubEnv("AI_LIMIT_PER_DAY", "1");
    await ask("one");
    await expect(ask("two")).rejects.toThrow("Today's AI limit");
  });

  it("falls back to 20 a minute when the setting is not a whole number", async () => {
    vi.stubEnv("AI_LIMIT_PER_MINUTE", "0");
    for (let call = 0; call < 20; call++) await ask(`call ${call}`);
    await expect(ask("one more")).rejects.toBeInstanceOf(AiRateLimitError);
  });

  it("answers 429 with Retry-After on the AI routes", async () => {
    await ask("one");
    await ask("two");
    await addPerson("Ana");
    const form = new FormData();
    form.set("text", "2 leeks");
    const ana = (await (await getDb()).select().from(people))[0].id;
    for (const response of [
      await parsePantryRoute(new Request("http://localhost/api/pantry/parse", { method: "POST", body: form }), undefined),
      await quickLog(json("/api/intake", { person: ana, date: "2026-12-10", text: "an apple" }), undefined),
      await planRoute(json("/api/plan", { week: WEEK }), undefined),
    ]) {
      expect(response.status).toBe(429);
      expect(Number(response.headers.get("retry-after"))).toBe(50);
      expect((await response.json()).error).toContain("Wait a minute");
    }
    expect(callCounters.ai.count()).toBe(2);
    expect(await (await getDb()).select().from(plans)).toHaveLength(0);
  });

  it("saves no blank cards when links can't be read yet", async () => {
    await ask("one");
    await ask("two");
    const links = { links: "https://blog.example.com/weeknight-tofu" };
    const refused = await addToLibrary(json("/api/library", links), undefined);
    expect(refused.status).toBe(429);
    expect(await (await getDb()).select().from(libraryCards)).toHaveLength(0);
    vi.setSystemTime(new Date("2026-12-10T12:01:00Z"));
    expect((await addToLibrary(json("/api/library", links), undefined)).status).toBe(200);
    expect(await (await getDb()).select().from(libraryCards)).toHaveLength(1);
  });
});

describe("the login limit", () => {
  const submit = (password: string, address: string) =>
    login(
      new NextRequest("http://localhost/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded", "x-forwarded-for": address },
        body: new URLSearchParams({ password }).toString(),
      }),
    );
  const location = async (password: string, address: string) => (await submit(password, address)).headers.get("location");

  it("blocks an address after too many wrong passwords, even for the right one", async () => {
    for (let attempt = 0; attempt < LOGIN_PER_ADDRESS.max; attempt++) {
      expect(await location("wrong", "198.51.100.1")).toBe("/login?error=password");
    }
    const blocked = await submit("unit-test-password", "198.51.100.1");
    expect(blocked.headers.get("location")).toBe("/login?error=wait");
    expect(blocked.headers.get("set-cookie")).toBeNull();
    expect(await location("unit-test-password", "198.51.100.2")).toBe("/");
  });

  it("starts over after a successful login", async () => {
    for (let round = 0; round < 3; round++) {
      for (let attempt = 0; attempt < LOGIN_PER_ADDRESS.max - 1; attempt++) await location("wrong", "198.51.100.1");
      expect(await location("unit-test-password", "198.51.100.1")).toBe("/");
    }
  });

  it("has a ceiling across addresses, which successful logins don't use up", async () => {
    const db = await getDb();
    const from = (address: string) => new Headers({ "x-forwarded-for": address });
    for (let login = 0; login < 5; login++) expect(await location("unit-test-password", "198.51.100.9")).toBe("/");
    for (let attempt = 0; attempt < LOGIN_OVERALL.max; attempt++) {
      expect(await takeLoginAttempt(db, from(`10.0.${attempt}.1`))).toBe(true);
    }
    expect(await takeLoginAttempt(db, from("10.9.9.9"))).toBe(false);
  });

  it("keeps no addresses", async () => {
    await location("wrong", "198.51.100.77");
    expect(JSON.stringify(await (await getDb()).select().from(rateLimits))).not.toContain("198.51.100.77");
  });

  it("refuses an oversized form", async () => {
    expect((await submit("x".repeat(20_000), "198.51.100.1")).status).toBe(413);
  });
});

describe("size and text limits", () => {
  /** A body sent in pieces, so there is no Content-Length to go by. */
  const chunked = (bytes: number, contentType: string) => {
    let left = bytes;
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        const size = Math.min(left, 64 * 1024);
        left -= size;
        if (size) controller.enqueue(new Uint8Array(size).fill(97));
        else controller.close();
      },
    });
    return new Request("http://localhost/api/pantry/parse", {
      method: "POST",
      headers: { "content-type": contentType },
      body,
      duplex: "half",
    } as RequestInit);
  };

  it("refuses a JSON body over the limit, with or without a length", async () => {
    await expect(readBody(chunked(MAX_JSON_BYTES + 1, "application/json"), z.string())).rejects.toMatchObject({ status: 413 });
    await expect(readBody(json("/", "x".repeat(MAX_JSON_BYTES)), z.string())).rejects.toMatchObject({ status: 413 });
  });

  it("refuses an upload over the limit that doesn't declare its length", async () => {
    const response = await parsePantryRoute(chunked(6_000_000, "multipart/form-data; boundary=x"), undefined);
    expect(response.status).toBe(413);
    expect(callCounters.ai.count()).toBe(0);
  });

  it("drops characters the database can't store from household text", () => {
    expect(newPersonBody.parse({ name: " An\u0000a\ud800 " })).toEqual({ name: "Ana" });
    expect(() => newPersonBody.parse({ name: "\u0000" })).toThrow("Enter a name.");
    expect(newRuleBody.parse({ text: "kiwi\u0000" }).text).toBe("kiwi");
  });
});

/** Every route handler in src/app/api, as [path, method]. */
async function handlers() {
  const files = readdirSync("src/app/api", { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith("route.ts"));
  const found: [string, string, (request: Request, context: unknown) => Promise<Response>][] = [];
  for (const file of files) {
    const route = await import(path.resolve("src/app/api", file));
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) {
      if (route[method]) found.push([file, method, route[method]]);
    }
  }
  return found;
}

describe("auth inside the handlers, behind the proxy", () => {
  it("every API handler except login refuses a request without a session", async () => {
    session.token = undefined;
    const all = (await handlers()).filter(
      // Logging in, by password or through Google or Apple, is what a request without a session is for.
      ([file]) =>
        file !== path.join("auth", "login", "route.ts") &&
        file !== path.join("auth", "test", "route.ts") &&
        !file.startsWith(path.join("auth", "[provider]")),
    );
    expect(all.length).toBeGreaterThanOrEqual(40);
    for (const [file, method, handler] of all) {
      const request = new Request("http://localhost/api/x", {
        method,
        body: method === "GET" ? undefined : "{}",
        headers: { accept: PROGRESS_TYPE },
      });
      const response = await handler(request, { params: Promise.resolve({ id: "1" }) });
      expect(response.status, `${method} ${file}`).toBe(401);
    }
    expect(callCounters.ai.count()).toBe(0);
  });
});

describe("planning progress", () => {
  const lines = async (response: Response) =>
    (await response.text())
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as ProgressLine);
  const plan = (headers: Record<string, string> = { accept: PROGRESS_TYPE }) =>
    planRoute(json("/api/plan", { week: WEEK }, headers), undefined);

  it("reports each step in order, then the week", async () => {
    await addPerson("Ana");
    const response = await plan();
    expect(response.headers.get("content-type")).toBe(PROGRESS_TYPE);
    expect(response.headers.get("cache-control")).toContain("no-transform");
    const received = await lines(response);
    const steps = received.flatMap((line) => (line.type === "step" ? [line.progress.step] : []));
    expect(steps).toEqual([...steps].sort((a, b) => a - b));
    expect(steps).toEqual(expect.arrayContaining([1, 2, 4, 5]));
    expect(received.at(-1)).toMatchObject({ type: "done", data: { week: WEEK, planned: true } });
  });

  it("ends with the error when the AI fails, and saves nothing", async () => {
    await addPerson("Ana");
    mockAi.setResponse("plan-meals", { nonsense: true });
    const received = await lines(await plan());
    expect(received.at(-1)).toMatchObject({ type: "error", status: 502, error: expect.stringContaining("try again") });
    expect(await (await getDb()).select().from(plans)).toHaveLength(0);
  });

  it("gives a plain JSON answer to a caller that didn't ask for progress", async () => {
    await addPerson("Ana");
    const response = await plan({});
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toMatchObject({ week: WEEK, planned: true });
  });
});

describe("security headers", () => {
  it("go on every path", async () => {
    const [rule] = await nextConfig.headers!();
    expect(rule.source).toBe("/:path*");
    const sent = Object.fromEntries(rule.headers.map(({ key, value }) => [key, value]));
    expect(sent["X-Frame-Options"]).toBe("DENY");
    expect(sent["X-Content-Type-Options"]).toBe("nosniff");
    expect(sent["Content-Security-Policy"]).toContain("frame-ancestors 'none'");
  });
});
