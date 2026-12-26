// The shopping list a phone keeps for when it has no signal.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { addTick, clearOffline, readList, readMissed, readTicks, saveList, sendTicks, sharedPlace, withTicks, type Tick } from "@/lib/offline-list";
import type { PlanState, ShoppingView } from "@/lib/plan/types";

const store = new Map<string, string>();
const item = (id: number, name = `item ${id}`): ShoppingView => ({ id, name, qty: 1, unit: "g", section: "produce", checked: false });
const plan = (week: string, ...shopping: ShoppingView[]) => ({ week, units: "us", shopping }) as Pick<PlanState, "week" | "units" | "shopping">;
const tick = (id: number, checked = true): Tick => ({ id, name: `item ${id}`, checked, today: "2026-12-23" });
const answer = (status: number) => new Response("{}", { status });
const THIS_WEEK = "2026-12-21";
const NEXT_WEEK = "2026-12-28";

beforeEach(() => {
  store.clear();
  vi.stubGlobal("window", new EventTarget());
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  });
});

describe("which list is kept", () => {
  it("is this week's until the Shopping List shows another", () => {
    saveList(plan(NEXT_WEEK, item(9)), false, THIS_WEEK);
    expect(readList()).toBeNull();
    saveList(plan(THIS_WEEK, item(1)), false, THIS_WEEK);
    expect(readList()?.week).toBe(THIS_WEEK);
    saveList(plan(NEXT_WEEK, item(9)), true, THIS_WEEK);
    // Looking at Today afterwards doesn't put this week's back over the list being shopped for.
    saveList(plan(THIS_WEEK, item(1)), false, THIS_WEEK);
    expect(readList()).toMatchObject({ week: NEXT_WEEK, items: [{ id: 9 }] });
    // Until that week is over.
    saveList(plan("2027-01-04", item(3)), false, "2027-01-04");
    expect(readList()?.week).toBe("2027-01-04");
  });
});

describe("waiting ticks", () => {
  it("keep only the last one for an item, and show on the list", () => {
    addTick(tick(1));
    addTick(tick(2));
    addTick(tick(1, false));
    expect(readTicks().map(({ id, checked }) => [id, checked])).toEqual([[2, true], [1, false]]);
    expect(withTicks([item(1), item(2), item(3)], readTicks()).map(({ checked }) => checked)).toEqual([false, true, false]);
  });

  it("are sent in order without their names, and forgotten once they arrive", async () => {
    const fetch = vi.fn(async () => answer(200));
    vi.stubGlobal("fetch", fetch);
    addTick(tick(1));
    addTick({ ...tick(2), purchasedGrams: 400 });
    expect(await Promise.all([sendTicks(), sendTicks()])).toEqual([2, 2]);
    expect((fetch.mock.calls as unknown as [string, RequestInit][]).map(([url, init]) => [url, JSON.parse(init.body as string)])).toEqual([
      ["/api/plan/shopping/1", { checked: true, today: "2026-12-23" }],
      ["/api/plan/shopping/2", { checked: true, today: "2026-12-23", purchasedGrams: 400 }],
    ]);
    expect(readTicks()).toEqual([]);
  });

  it.each([401, 429, 500, 503])("stay when the server answers %i", async (status) => {
    vi.stubGlobal("fetch", async () => answer(status));
    addTick(tick(1));
    expect(await sendTicks()).toBe(0);
    expect(readTicks()).toHaveLength(1);
    expect(readMissed()).toEqual([]);
  });

  it("stay when there is still no signal, and go next time", async () => {
    addTick(tick(1));
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("Failed to fetch")));
    expect(await sendTicks()).toBe(0);
    vi.stubGlobal("fetch", async () => answer(200));
    expect(await sendTicks()).toBe(1);
  });

  it("are named when the item has left the list, and don't hold up the rest", async () => {
    vi.stubGlobal("fetch", async (url: string) => answer(url.endsWith("/1") ? 404 : 200));
    addTick(tick(1));
    addTick(tick(2));
    expect(await sendTicks()).toBe(1);
    expect(readTicks()).toEqual([]);
    expect(readMissed()).toEqual(["item 1"]);
  });

  it("changed while being sent are sent again", async () => {
    const sent: boolean[] = [];
    vi.stubGlobal("fetch", async (_: string, init: RequestInit) => {
      sent.push(JSON.parse(init.body as string).checked);
      if (sent.length === 1) addTick(tick(1, false));
      return answer(200);
    });
    addTick(tick(1));
    await sendTicks();
    expect(sent).toEqual([true, false]);
  });
});

it("signing out leaves nothing", () => {
  saveList(plan(THIS_WEEK, item(1)), true, THIS_WEEK);
  addTick(tick(1));
  clearOffline();
  expect([...store.keys()]).toEqual([]);
});

it("a browser that won't keep anything says so, instead of losing the tick", () => {
  vi.stubGlobal("localStorage", { getItem: () => null, setItem: () => { throw new Error("full"); } });
  expect(addTick(tick(1))).toBe(false);
  expect(() => saveList(plan(THIS_WEEK, item(1)), true, THIS_WEEK)).not.toThrow();
});

describe("a list shared by link", () => {
  const token = "c".repeat(43);
  const shared = sharedPlace(token);

  it("is kept apart from the phone's own list, and its ticks go to the link", async () => {
    saveList(plan(THIS_WEEK, item(1)), true, THIS_WEEK);
    saveList(plan(NEXT_WEEK, item(7)), true, THIS_WEEK, new Date(), shared);
    expect(readList()).toMatchObject({ week: THIS_WEEK, items: [{ id: 1 }] });
    expect(readList(shared)).toMatchObject({ week: NEXT_WEEK, items: [{ id: 7 }] });

    addTick(tick(1));
    addTick(tick(7), shared);
    const fetch = vi.fn(async () => answer(200));
    vi.stubGlobal("fetch", fetch);
    expect(await sendTicks(shared)).toBe(1);
    expect((fetch.mock.calls as unknown as [string][]).map(([url]) => url)).toEqual([`/api/list/${token}/items/7`]);
    expect(readTicks()).toEqual([tick(1)]);
    expect(readTicks(shared)).toEqual([]);
  });

  it("a link that was stopped leaves its ticks as missed", async () => {
    addTick(tick(7), shared);
    vi.stubGlobal("fetch", async () => answer(404));
    expect(await sendTicks(shared)).toBe(0);
    expect(readMissed(shared)).toEqual(["item 7"]);
    expect(readMissed()).toEqual([]);
  });

  it("stays when the phone's own list is cleared at sign-out", () => {
    saveList(plan(THIS_WEEK, item(7)), true, THIS_WEEK, new Date(), shared);
    clearOffline();
    expect(readList(shared)?.items).toHaveLength(1);
  });
});
