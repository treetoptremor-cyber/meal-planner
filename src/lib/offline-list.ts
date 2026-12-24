// The one part of the household's data kept on the phone: the shopping list last looked at, and
// ticks made while the app couldn't be reached. It lets the list work in a shop with no signal.
// The login page and logging out both clear it.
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

const LIST = "dejeuner:offline-list";
const TICKS = "dejeuner:offline-ticks";
/** Ticks the server refused, because the list had changed by the time they were sent. */
const MISSED = "dejeuner:offline-missed";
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

export const readList = () => read<SavedList | null>(LIST, null);
export const readTicks = () => read<Tick[]>(TICKS, []);
export const readMissed = () => read<string[]>(MISSED, []);
export const clearMissed = () => write(MISSED, []);

/**
 * Keeps a week's list for later. The Shopping List page always keeps the week it shows. Other
 * pages only bring the kept week up to date, or start with this week's when there is none.
 */
export function saveList(plan: Pick<PlanState, "week" | "units" | "shopping">, shown: boolean, thisWeek: string, now = new Date()) {
  const kept = readList();
  if (!shown && plan.week !== (kept && kept.week >= thisWeek ? kept.week : thisWeek)) return;
  const items = plan.shopping.map(({ id, name, qty, unit, section, checked, uncertain }) => ({ id, name, qty, unit, section, checked, uncertain }));
  write(LIST, { week: plan.week, units: plan.units, savedAt: now.toISOString(), items } satisfies SavedList);
}

/** Holds a tick until the app can be reached. A later tick of the same item replaces an earlier one. */
export const addTick = (tick: Tick) => write(TICKS, [...readTicks().filter(({ id }) => id !== tick.id), tick]);

function dropTick(id: number) {
  const ticks = readTicks();
  if (ticks.some((tick) => tick.id === id)) write(TICKS, ticks.filter((tick) => tick.id !== id));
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
    for (const key of [LIST, TICKS, MISSED]) localStorage.removeItem(key);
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

export const snapshot = () => {
  try {
    return [LIST, TICKS, MISSED].map((key) => localStorage.getItem(key) ?? "").join("\n");
  } catch {
    return "";
  }
};

async function sendAll(): Promise<number> {
  let sent = 0;
  for (;;) {
    const [tick] = readTicks();
    if (!tick) return sent;
    const { id, name, ...body } = tick;
    let response: Response;
    try {
      response = await fetch(`/api/plan/shopping/${id}`, {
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
    const waiting = readTicks().find((other) => other.id === id);
    if (JSON.stringify(waiting) === JSON.stringify(tick)) dropTick(id);
    if (response.ok) sent++;
    else write(MISSED, [...new Set([...readMissed(), name])]);
  }
}

let sending: Promise<number> | null = null;

/** Sends the waiting ticks in order, one tab at a time. Resolves to how many arrived. */
export function sendTicks(): Promise<number> {
  if (!readTicks().length) return Promise.resolve(0);
  if (sending) return sending;
  const work: Promise<number> = navigator.locks ? navigator.locks.request(TICKS, sendAll).then((sent) => sent) : sendAll();
  sending = work.finally(() => {
    sending = null;
  });
  return sending;
}
