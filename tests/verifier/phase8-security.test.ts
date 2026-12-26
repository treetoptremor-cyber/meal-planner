// Verifier (phase 8): security pass and hardening, checked independently of the builder's tests.
// Mock adapters only; call counts come from the mock call counters.
import { readdirSync } from "node:fs";
import http from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mockAi, type AiPrompt } from "@/lib/adapters/ai";
import { callCounters, resetCallCounters } from "@/lib/adapters/counter";
import { createLiveTransport } from "@/lib/adapters/fetcher/live";
import { isPublicAddress, parseSafeUrl } from "@/lib/adapters/fetcher/safe-url";
import { createSessionToken } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import {
  aiCalls,
  apiCache,
  cookEvents,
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
import { addPerson, addRules, listPeople } from "@/lib/household/store";
import { generatePlan } from "@/lib/plan/store";
import { PROGRESS_TYPE } from "@/lib/progress";

const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const WEEK = "2027-02-01";

beforeEach(async () => {
  vi.unstubAllEnvs();
  vi.stubEnv("SESSION_SECRET", "verifier-session-secret-p8-xxxx");
  session.token = createSessionToken(1);
  resetCallCounters();
  mockAi.reset();
  const db = await getDb();
  for (const table of [intakeLogs, cookEvents, shoppingItems, planMeals, plans, apiCache, aiCalls, ingredientFoods, libraryCards, pantryItems, people, settings, rateLimits]) {
    await db.delete(table);
  }
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
});

type Handler = (request: Request, context: unknown) => Promise<Response>;
async function allHandlers() {
  const files = readdirSync("src/app/api", { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith("route.ts"));
  const out: { file: string; method: string; handler: Handler }[] = [];
  for (const file of files) {
    const mod = await import(path.resolve("src/app/api", file));
    for (const method of ["GET", "POST", "PUT", "PATCH", "DELETE"]) if (mod[method]) out.push({ file, method, handler: mod[method] });
  }
  return out;
}
const ctx = { params: Promise.resolve({ id: "1" }) };
const json = (url: string, body: unknown, method = "POST", headers: Record<string, string> = {}) =>
  new Request(`http://localhost${url}`, { method, headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });

// ---------------------------------------------------------------------------------------
describe("auth: every API handler rejects missing, forged, tampered and expired sessions", () => {
  it("answers 401 and makes no external call", async () => {
    const valid = createSessionToken(1);
    const [payload] = valid.split(/\.(?=[^.]+$)/);
    const expired = createSessionToken(1, Date.now() - 31 * 24 * 3600 * 1000);
    const bad = [
      undefined,
      "",
      "v1.9999999999.AAAA",
      "v3.1.9999999999.AAAA",
      `${payload}.${"A".repeat(43)}`, // right shape, wrong signature
      valid.replace(/^v3\.1\.\d+/, "v3.1.9999999999"), // later expiry, old signature
      expired,
      `${valid} `,
      "admin",
    ];
    const handlers = (await allHandlers()).filter(
      // The Google and Apple routes are ways of signing in. Covered in tests/unit/accounts.test.ts.
      // A list shared by link is opened by its link instead. Covered in tests/unit/share.test.ts.
      ({ file }) =>
        !file.startsWith(path.join("auth", "test")) &&
        !file.startsWith(path.join("auth", "[provider]")) &&
        !file.startsWith(path.join("list", "[token]")),
    );
    expect(handlers.length).toBeGreaterThanOrEqual(40);
    let checked = 0;
    for (const token of bad) {
      session.token = token;
      for (const { file, method, handler } of handlers) {
        const request = new Request("http://localhost/api/x", {
          method,
          body: method === "GET" ? undefined : "{}",
          headers: { accept: PROGRESS_TYPE, "content-type": "application/json" },
        });
        const response = await handler(request, ctx);
        expect(response.status, `${method} ${file} token=${String(token).slice(0, 20)}`).toBe(401);
        checked++;
      }
    }
    expect(checked).toBe(bad.length * handlers.length);
    expect(Object.values(callCounters).reduce((n, c) => n + c.count(), 0)).toBe(0);
  });

  it("a session signed with an old secret stops working when SESSION_SECRET changes", async () => {
    const { GET } = await import("@/app/api/status/route");
    expect((await GET()).status).toBe(200);
    vi.stubEnv("SESSION_SECRET", "a-different-session-secret");
    expect((await GET()).status).toBe(401);
  });
});

// ---------------------------------------------------------------------------------------
describe("fetcher: address blocking", () => {
  const hostile = [
    "file:///etc/passwd",
    "ftp://example.com/x",
    "gopher://example.com/",
    "javascript:alert(1)",
    "data:text/html,hi",
    "http://localhost/",
    "http://LOCALHOST./",
    "http://foo.localhost/",
    "http://127.0.0.1/",
    "http://127.1/",
    "http://2130706433/",
    "http://0x7f000001/",
    "http://017700000001/",
    "http://0/",
    "http://0.0.0.0/",
    "http://169.254.169.254/latest/meta-data/",
    "http://[fd00:ec2::254]/",
    "http://metadata.google.internal/",
    "http://metadata/",
    "http://10.1.2.3/",
    "http://172.31.255.255/",
    "http://192.168.1.1/",
    "http://100.64.0.1/",
    "http://[::1]/",
    "http://[::]/",
    "http://[::ffff:127.0.0.1]/",
    "http://[::ffff:a9fe:a9fe]/",
    "http://[fe80::1]/",
    "http://[fc00::1]/",
    "http://[64:ff9b::7f00:1]/",
    "http://[2002:7f00:1::]/",
    "http://user:pass@example.com/",
    "http://printer.local/",
    "http://router.home.arpa/",
    "http://intranet/",
    "https://169.254.169.254.nip.io.internal/",
  ];
  it.each(hostile)("refuses %s before any request", (url) => {
    expect(() => parseSafeUrl(url)).toThrow();
  });

  it("allows ordinary public links", () => {
    expect(parseSafeUrl("https://recipes.example.com/a#x").href).toBe("https://recipes.example.com/a");
    expect(isPublicAddress("93.184.216.34")).toBe(true);
    expect(isPublicAddress("2606:2800:220:1:248:1893:25c8:1946")).toBe(true);
  });

  it("refuses hosts that resolve to private addresses, and redirects to blocked targets, on connect", async () => {
    const server = http.createServer((req, res) => {
      if (req.url === "/to-metadata") res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" }).end();
      else if (req.url === "/to-named") res.writeHead(302, { location: "http://evil.example.com/" }).end();
      else if (req.url === "/to-file") res.writeHead(302, { location: "file:///etc/passwd" }).end();
      else res.writeHead(200, { "content-type": "text/html" }).end("<p>secret internal page</p>");
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const start = `http://127.0.0.1:${port}/`;
    try {
      // Only the test server's own first hop is let through the URL check.
      const transport = createLiveTransport({
        checkUrl: (raw) => (raw.startsWith(start) ? new URL(raw) : parseSafeUrl(raw)),
        isAllowedAddress: (a) => a === "127.0.0.1" || isPublicAddress(a),
        resolve: async (host) => (host === "evil.example.com" ? [{ address: "10.0.0.5", family: 4 }] : [{ address: host, family: 4 }]),
      });
      for (const route of ["to-metadata", "to-named", "to-file"]) {
        await expect(transport(new URL(`${start}${route}`)), route).rejects.toMatchObject({ reason: "blocked" });
      }
      // A public-looking name that resolves to a private address is refused at connect.
      const strict = createLiveTransport({ resolve: async () => [{ address: "127.0.0.1", family: 4 }] });
      await expect(strict(new URL(`http://rebind.example.com:${port}/`))).rejects.toMatchObject({ reason: "blocked" });
      const mixed = createLiveTransport({
        resolve: async () => [
          { address: "93.184.216.34", family: 4 },
          { address: "127.0.0.1", family: 4 },
        ],
      });
      await expect(mixed(new URL(`http://mixed.example.com:${port}/`))).rejects.toMatchObject({ reason: "blocked" });
    } finally {
      server.close();
    }
  });

  it("the library route rejects blocked links without saving a card or calling anything", async () => {
    const { POST } = await import("@/app/api/library/route");
    const response = await POST(json("/api/library", { links: "http://169.254.169.254/\nfile:///etc/passwd\nhttp://localhost:3000/" }), undefined);
    const body = await response.json();
    expect(JSON.stringify(body)).toMatch(/rejected/);
    expect(await (await getDb()).select().from(libraryCards)).toHaveLength(0);
    expect(callCounters.fetcher.count() + callCounters.ai.count()).toBe(0);
  });
});

// ---------------------------------------------------------------------------------------
describe("uploads: type and size limits", () => {
  const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
  const upload = async (files: { name: string; type: string; bytes: Uint8Array }[]) => {
    const { POST } = await import("@/app/api/pantry/parse/route");
    const form = new FormData();
    for (const f of files) form.append("photos", new File([f.bytes as BlobPart], f.name, { type: f.type }));
    return POST(new Request("http://localhost/api/pantry/parse", { method: "POST", body: form }), undefined);
  };
  const text = (s: string) => new TextEncoder().encode(s);

  it.each([
    ["SVG labelled as PNG", "a.png", "image/png", text('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')],
    ["HTML labelled as JPEG", "a.jpg", "image/jpeg", text("<html><script>alert(1)</script></html>")],
    ["PDF", "a.pdf", "application/pdf", text("%PDF-1.4 ...")],
    ["empty file", "a.png", "image/png", new Uint8Array(0)],
    ["truncated PNG signature", "a.png", "image/png", PNG.subarray(0, 4)],
    ["HEIC-like box", "a.heic", "image/heic", Buffer.from("0000001866747970686569630000", "hex")],
  ])("refuses %s with 400 and no AI call", async (_label, name, type, bytes) => {
    const response = await upload([{ name, type, bytes: bytes as Uint8Array }]);
    expect(response.status).toBe(400);
    expect((await response.json()).error).toMatch(/JPEG|PNG|photo/i);
    expect(callCounters.ai.count()).toBe(0);
  });

  it("refuses 6 photos, and photos over 4 MB together, with no AI call", async () => {
    const six = Array.from({ length: 6 }, (_, i) => ({ name: `${i}.png`, type: "image/png", bytes: Buffer.concat([PNG, Buffer.from([i])]) }));
    expect((await upload(six)).status).toBe(400);
    const big = Buffer.concat([PNG, Buffer.alloc(2_200_000, 1)]);
    const response = await upload([
      { name: "a.png", type: "image/png", bytes: big },
      { name: "b.png", type: "image/png", bytes: Buffer.concat([big, Buffer.from([2])]) },
    ]);
    expect(response.status).toBe(413);
    expect(callCounters.ai.count()).toBe(0);
  });

  it("accepts a real PNG signature even when the browser claims another type", async () => {
    const response = await upload([{ name: "x.bin", type: "application/octet-stream", bytes: Buffer.concat([PNG, Buffer.from([7])]) }]);
    expect(response.status).toBe(200);
    expect(callCounters.ai.count()).toBe(1);
  });

  it("refuses a 300 KB JSON body on an ordinary route", async () => {
    const { POST } = await import("@/app/api/people/route");
    const response = await POST(json("/api/people", { name: "x".repeat(300_000) }), undefined);
    expect(response.status).toBe(413);
    expect(await (await getDb()).select().from(people)).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------
describe("AI rate limit across AI routes", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2027-02-01T09:00:05Z"));
    session.token = createSessionToken(1);
  });

  it("10 concurrent distinct pantry parses with a limit of 3: exactly 3 AI calls, the rest 429", async () => {
    vi.stubEnv("AI_LIMIT_PER_MINUTE", "3");
    const { POST } = await import("@/app/api/pantry/parse/route");
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, i) => {
        const form = new FormData();
        form.set("text", `${i + 1} carrots`);
        return POST(new Request("http://localhost/api/pantry/parse", { method: "POST", body: form }), undefined);
      }),
    );
    const statuses = responses.map((r) => r.status).sort();
    expect(statuses.filter((s) => s === 200)).toHaveLength(3);
    expect(statuses.filter((s) => s === 429)).toHaveLength(7);
    expect(callCounters.ai.count()).toBe(3);
    for (const r of responses.filter((r) => r.status === 429)) expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
  });

  it("rules/expand, replan (streamed), Something new and library re-read answer 429, never 500, and call no AI", async () => {
    vi.stubEnv("AI_LIMIT_PER_MINUTE", "1000");
    await addPerson("Sam");
    const [sam] = await listPeople();
    // Plan first (AI fills the empty library), while under the limit.
    await generatePlan(WEEK);
    const meal = (await (await getDb()).select().from(planMeals)).find((m) => m.slot === "dinner" && m.kind === "idea")!;
    await (await getDb()).update(planMeals).set({ alternates: [] });
    await addRules(sam.id, "kiwi", "avoid");
    const { POST: library } = await import("@/app/api/library/route");
    // Use up the limit.
    vi.stubEnv("AI_LIMIT_PER_MINUTE", "1");
    await (await getDb()).delete(rateLimits);
    const form = new FormData();
    form.set("text", "2 leeks");
    const { POST: parse } = await import("@/app/api/pantry/parse/route");
    expect((await parse(new Request("http://localhost/api/pantry/parse", { method: "POST", body: form }), undefined)).status).toBe(200);
    resetCallCounters();

    const { POST: expand } = await import("@/app/api/rules/expand/route");
    const { POST: replan } = await import("@/app/api/plan/replan/route");
    const { POST: swap } = await import("@/app/api/plan/meals/[id]/swap/route");
    const expandRes = await expand(new Request("http://localhost/api/rules/expand", { method: "POST" }), undefined);
    expect(expandRes.status).toBe(429);
    const swapRes = await swap(new Request("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id: String(meal.id) }) });
    expect(swapRes.status).toBe(400);
    expect(await swapRes.text()).toContain("Something new");
    expect(callCounters.ai.count()).toBe(0);
    const { POST: fresh } = await import("@/app/api/plan/meals/[id]/new/route");
    const freshRes = await fresh(new Request("http://localhost/x", { method: "POST" }), { params: Promise.resolve({ id: String(meal.id) }) });
    expect(freshRes.status).toBe(429);
    const replanRes = await replan(json("/api/plan/replan", { week: WEEK }, "POST", { accept: PROGRESS_TYPE }), undefined);
    const lines = (await replanRes.text()).trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.at(-1)).toMatchObject({ type: "error", status: 429 });
    const libRes = await library(json("/api/library", { links: "https://blog.example.com/weeknight-tofu" }), undefined);
    expect(libRes.status).toBe(429);
    expect(callCounters.ai.count()).toBe(0);
    // The plan is still there and intact.
    expect((await (await getDb()).select().from(planMeals)).length).toBeGreaterThanOrEqual(14);
  });
});

// ---------------------------------------------------------------------------------------
describe("hard rules in the §5 household: sesame allergy against sneaky AI answers", () => {
  it("no plan meal holds sesame in any form; at most 2 AI calls", async () => {
    vi.stubEnv("AI_LIMIT_PER_MINUTE", "1000");
    await addPerson("Sam");
    await addPerson("Alex");
    const [sam] = await listPeople();
    await addRules(sam.id, "sesame", "allergy");
    const sneaks = ["tahini", "sesame oil", "toasted sesame seeds", "za'atar", "hummus", "halva", "gomasio", "furikake", "benne seeds", "baba ghanoush", "Tahina sauce"];
    const ing = (name: string) => ({ name, qty: 100, unit: "g", grams: 100, query: name });
    mockAi.setResponse("plan-meals", (prompt: AiPrompt) => {
      const { slots } = JSON.parse(prompt.input) as { slots: { index: number }[] };
      return {
        slots: slots.map(({ index }) => ({
          index,
          options: [0, 1, 2].map((n) => ({
            title: `Bowl ${index}-${n}`,
            summary: "A bowl.",
            cuisine: null,
            cook_minutes: 20,
            ingredients: [ing("rice"), ing(sneaks[(index * 3 + n) % sneaks.length])],
          })),
        })),
      };
    });
    const state = await generatePlan(WEEK);
    expect(callCounters.ai.count()).toBeLessThanOrEqual(2);
    expect(JSON.stringify(state)).not.toMatch(/sesame|tahin|za.?atar|hummus|halva|gomasio|furikake|benne|baba ghanoush/i);
  });
});
