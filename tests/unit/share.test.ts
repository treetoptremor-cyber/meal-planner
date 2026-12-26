// A shopping list shared by link: whoever has the link reads it and ticks things off, with no
// account, and sees nothing else of the sharer's.
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as itemRoute from "@/app/api/list/[token]/items/[id]/route";
import * as listRoute from "@/app/api/list/[token]/route";
import * as shareRoute from "@/app/api/share/route";
import { OWNER_ID, runAs } from "@/lib/auth/current-user";
import { createSessionToken } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { pantryItems, plans, prepBatches, settings, shoppingItems, shoppingShares, users } from "@/lib/db/schema";
import { listPantry } from "@/lib/pantry/store";
import { startSharing } from "@/lib/plan/share";
import { getPlanState } from "@/lib/plan/store";
import { getPrepState, planBatch } from "@/lib/prep/store";
import { proxy } from "@/proxy";

const session = vi.hoisted(() => ({ token: undefined as string | undefined }));
vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => (session.token ? { value: session.token } : undefined) }),
}));

const WEEK = "2026-12-14";

type Handler<P> = (request: Request, context: { params: Promise<P> }) => Promise<Response>;
const json = async (response: Response) => ({ status: response.status, body: await response.json() });

const settingsCall = (handler: unknown, method: string) =>
  (handler as Handler<object>)(new Request("http://localhost/api/share", { method }), { params: Promise.resolve({}) }).then(json);

const readList = (token: string, week = WEEK) =>
  (listRoute.GET as Handler<{ token: string }>)(new Request(`http://localhost/api/list/${token}?week=${week}`), { params: Promise.resolve({ token }) }).then(json);

const tick = (token: string, id: number, checked = true) =>
  (itemRoute.PATCH as Handler<{ token: string; id: string }>)(
    new Request(`http://localhost/api/list/${token}/items/${id}`, {
      method: "PATCH",
      body: JSON.stringify({ checked, today: WEEK }),
      headers: { "content-type": "application/json" },
    }),
    { params: Promise.resolve({ token, id: String(id) }) },
  ).then(json);

/** Signs in as the owner, shares the list, then signs out again. */
async function share(): Promise<string> {
  session.token = createSessionToken(OWNER_ID);
  const { body } = await settingsCall(shareRoute.POST, "POST");
  session.token = undefined;
  return body.token;
}

beforeEach(async () => {
  vi.stubEnv("SESSION_SECRET", "unit-test-session-secret-value");
  const db = await getDb();
  for (const table of [shoppingShares, shoppingItems, prepBatches, plans, pantryItems, settings]) await db.delete(table);
  // A batch to make puts its inputs on the week's list.
  const pickle = (await getPrepState(WEEK)).templates.find((entry) => entry.name === "Pickled red onion")!;
  await planBatch(WEEK, pickle.id, 1, WEEK);
  session.token = undefined;
});
afterEach(() => vi.unstubAllEnvs());

describe("a shared list, opened by its link", () => {
  it("shows the list to someone who isn't signed in, and nothing else of the week", async () => {
    const token = await share();
    const { status, body } = await readList(token);
    expect(status).toBe(200);
    expect(Object.keys(body).sort()).toEqual(["planned", "shopping", "units", "week"]);
    expect(body.week).toBe(WEEK);
    expect(body.shopping.map((line: { name: string }) => line.name)).toContain("red onion");
  });

  it("ticks into the sharer's pantry, and unticks out of it", async () => {
    const token = await share();
    const line = (await getPlanState(WEEK)).shopping.find((entry) => entry.name === "red onion")!;
    const ticked = await tick(token, line.id);
    expect(ticked.status).toBe(200);
    expect(Object.keys(ticked.body).sort()).toEqual(["planned", "shopping", "units", "week"]);
    expect(ticked.body.shopping.find((entry: { id: number }) => entry.id === line.id).checked).toBe(true);
    expect((await listPantry()).map((entry) => entry.name)).toContain("red onion");
    await tick(token, line.id, false);
    expect((await listPantry()).map((entry) => entry.name)).not.toContain("red onion");
  });

  it("keeps one link until sharing stops, and then the link opens nothing", async () => {
    const token = await share();
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await share()).toBe(token);

    session.token = createSessionToken(OWNER_ID);
    expect((await settingsCall(shareRoute.GET, "GET")).body).toEqual({ token });
    expect((await settingsCall(shareRoute.DELETE, "DELETE")).body).toEqual({ token: null });
    expect((await settingsCall(shareRoute.GET, "GET")).body).toEqual({ token: null });
    session.token = undefined;

    const line = (await getPlanState(WEEK)).shopping[0];
    expect((await readList(token)).status).toBe(404);
    expect((await tick(token, line.id)).status).toBe(404);
    expect(await listPantry()).toEqual([]);
    // Shared again, it is a new link.
    expect(await share()).not.toBe(token);
  });

  it("opens nothing for a made-up link", async () => {
    await share();
    expect((await readList("a".repeat(43))).status).toBe(404);
    expect((await readList("nope")).status).toBe(404);
  });

  it("can't tick another account's lines", async () => {
    const [{ id: sam }] = await (await getDb()).insert(users).values({}).returning();
    const { token } = await runAs(sam, startSharing);
    const line = (await getPlanState(WEEK)).shopping.find((entry) => entry.name === "red onion")!;
    expect((await tick(token, line.id)).status).toBeGreaterThanOrEqual(400);
    expect((await getPlanState(WEEK)).shopping.find((entry) => entry.id === line.id)!.checked).toBe(false);
    expect(await listPantry()).toEqual([]);
  });

  it("is shared and stopped only by someone signed in", async () => {
    expect((await settingsCall(shareRoute.POST, "POST")).status).toBe(401);
    expect((await settingsCall(shareRoute.GET, "GET")).status).toBe(401);
    expect((await settingsCall(shareRoute.DELETE, "DELETE")).status).toBe(401);
  });

  it("gets past sign-in only at a list's own addresses", () => {
    const token = "b".repeat(43);
    const status = (path: string) => proxy(new NextRequest(`http://localhost${path}`)).status;
    for (const path of [`/list/${token}`, `/list/${token}?week=${WEEK}`, `/api/list/${token}`, `/api/list/${token}/items/12`]) {
      expect(status(path), path).toBe(200);
    }
    expect(status("/api/share")).toBe(401);
    expect(status("/api/list/short")).toBe(401);
    expect(status(`/api/list/${token}/other`)).toBe(401);
    expect(status("/list")).toBe(307);
  });
});
