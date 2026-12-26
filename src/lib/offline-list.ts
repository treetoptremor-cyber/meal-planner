// The one part of the household's data kept on the phone: the shopping list last looked at, and
// ticks made while the app couldn't be reached. It lets the list work in a shop with no signal.
// The login page and logging out both clear it. A list shared by link is kept the same way, apart
// from the phone's own, for whoever opened the link.
import type { PlanState, ShoppingView } from "./plan/types";

export type SavedItem = Pick<ShoppingView, "id" | "name" | "qty" | "unit" | "section" | "checked" | "uncertain">;

export interface SavedList {
  week: string;
  units: PlanState["units"];
  savedAt: string;
  items: SavedItem[];
}

export interface Tick {
  id: number;
  name: string;
  checked: boolean;
  /** The day it was bought, which its use-by date counts from. */
  today: string;
  purchasedGrams?: number;
}

/** Which list: the signed-in person's own, or one shared by link. */
export interface Place {
  list: string;
  ticks: string;
  /** Ticks the server refused, because the list had changed by the time they were sent. */
  missed: string;
  tickUrl: (id: number) => string;
}

export const OWN: Place = {
  list: "dejeuner:offline-list",
  ticks: "dejeuner:offline-ticks",
  missed: "dejeuner:offline-missed",
  tickUrl: (id) => `/api/plan/shopping/${id}`,
};

export const sharedPlace = (token: string): Place => ({
  list: `dejeuner:shared-list:${token}`,
  ticks: `dejeuner:shared-ticks:${token}`,
  missed: `dejeuner:shared-missed:${token}`,
  tickUrl: (id) => `/api/list/${token}/items/${id}`,
});

const CHANGED = "dejeuner:offline-changed";

/** Announced after waiting ticks reach the server, so the open week and pantry are read again. */
export const TICKS_SENT = "/api/plan/shopping/offline-ticks";

function read<T>(key: string, fallback: T): T {
  try {
    return (JSON.parse(localStorage.getItem(key) ?? "null") as T | null) ?? fallback;
  } catch {
    return fallback;
  }
}

/** False when the browser wouldn't keep it (private browsing, or no room). */
function write(key: string, value: unknown): boolean {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    return false;
  }
  window.dispatchEvent(new Event(CHANGED));
  return true;
}

export const readList = (place = OWN) => read<SavedList | null>(place.list, null);
export const readTicks = (place = OWN) => read<Tick[]>(place.ticks, []);
export const readMissed = (place = OWN) => read<string[]>(place.missed, []);
export const clearMissed = (place = OWN) => write(place.missed, []);

/**
 * Keeps a week's list for later. The Shopping List page always keeps the week it shows. Other
 * pages only bring the kept week up to date, or start with this week's when there is none.
 */
export function saveList(plan: Pick<PlanState, "week" | "units" | "shopping">, shown: boolean, thisWeek: string, now = new Date(), place = OWN) {
  const kept = readList(place);
  if (!shown && plan.week !== (kept && kept.week >= thisWeek ? kept.week : thisWeek)) return;
  const items = plan.shopping.map(({ id, name, qty, unit, section, checked, uncertain }) => ({ id, name, qty, unit, section, checked, uncertain }));
  write(place.list, { week: plan.week, units: plan.units, savedAt: now.toISOString(), items } satisfies SavedList);
}

/** Holds a tick until the app can be reached. A later tick of the same item replaces an earlier one. */
export const addTick = (tick: Tick, place = OWN) => write(place.ticks, [...readTicks(place).filter(({ id }) => id !== tick.id), tick]);

function dropTick(id: number, place: Place) {
  const ticks = readTicks(place);
  if (ticks.some((tick) => tick.id === id)) write(place.ticks, ticks.filter((tick) => tick.id !== id));
}

/** The list with waiting ticks shown as made. */
export function withTicks<T extends SavedItem>(items: T[], ticks: Tick[]): T[] {
  if (!ticks.length) return items;
  const byId = new Map(ticks.map((tick) => [tick.id, tick]));
  return items.map((item) => {
    const tick = byId.get(item.id);
    if (!tick) return item;
    return { ...item, checked: tick.checked, ...(tick.purchasedGrams ? { qty: tick.purchasedGrams, unit: "g" as const, uncertain: false } : {}) };
  });
}

/** For signing out: the next person on this phone sees none of it. */
export function clearOffline() {
  try {
    for (const key of [OWN.list, OWN.ticks, OWN.missed]) localStorage.removeItem(key);
  } catch {
    return;
  }
  window.dispatchEvent(new Event(CHANGED));
}

/** For `useSyncExternalStore`. Other tabs' changes arrive as `storage`. */
export function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}

export const snapshot = (place = OWN) => {
  try {
    return [place.list, place.ticks, place.missed].map((key) => localStorage.getItem(key) ?? "").join("\n");
  } catch {
    return "";
  }
};

async function sendAll(place: Place): Promise<number> {
  let sent = 0;
  for (;;) {
    const [tick] = readTicks(place);
    if (!tick) return sent;
    const { id, name, ...body } = tick;
    let response: Response;
    try {
      response = await fetch(place.tickUrl(id), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
    } catch {
      return sent;
    }
    // Signed out, busy or broken: keep it for the next try. Sending one twice changes nothing more.
    if (response.status === 401 || response.status === 429 || response.status >= 500) return sent;
    // Ticked again while this was on its way: the newer tick still has to go.
    const waiting = readTicks(place).find((other) => other.id === id);
    if (JSON.stringify(waiting) === JSON.stringify(tick)) dropTick(id, place);
    if (response.ok) sent++;
    else write(place.missed, [...new Set([...readMissed(place), name])]);
  }
}

const sending = new Map<string, Promise<number>>();

/** Sends the waiting ticks in order, one tab at a time. Resolves to how many arrived. */
export function sendTicks(place = OWN): Promise<number> {
  if (!readTicks(place).length) return Promise.resolve(0);
  const already = sending.get(place.ticks);
  if (already) return already;
  const send = () => sendAll(place);
  const work: Promise<number> = navigator.locks ? navigator.locks.request(place.ticks, send).then((sent) => sent) : send();
  const done = work.finally(() => sending.delete(place.ticks));
  sending.set(place.ticks, done);
  return done;
}
