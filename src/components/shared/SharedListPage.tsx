"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BASKET_PAINTING } from "@/art";
import { useOfflineList } from "@/components/offline/useOfflineList";
import { EditPurchase } from "@/components/plan/DryWeight";
import { ShoppingRows } from "@/components/plan/ShoppingRows";
import { Icon } from "@/components/shell/Icons";
import { Notice } from "@/components/ui";
import { addTick, clearMissed, readTicks, saveList, sendTicks, sharedPlace, withTicks, type SavedItem, type Tick } from "@/lib/offline-list";
import { addDays, formatDate, localToday } from "@/lib/pantry/amounts";
import type { SharedList } from "@/lib/plan/share";
import { mondayOf } from "@/lib/plan/week";

/** Someone else ticking things off shows up this often, and whenever the page comes back. */
const REFRESH_MS = 30_000;

type Failure = { gone: boolean; message: string };
class Unreachable extends Error {}
class Refused extends Error {
  constructor(message: string, readonly gone: boolean) {
    super(message);
  }
}

const failureOf = (error: unknown): Failure =>
  error instanceof Refused ? { gone: error.gone, message: error.message } : { gone: false, message: "Something went wrong. Please try again." };

const noChange = () => () => {};

async function call(method: string, url: string, body?: unknown): Promise<SharedList> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new Unreachable("Couldn't reach the app.");
  }
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Refused(data?.error ?? "Something went wrong. Please try again.", response.status === 404);
  }
  return data as SharedList;
}

const range = (week: string) => `${formatDate(week)} – ${formatDate(addDays(week, 6))}`;

/** A shopping list shared by link: anyone with it can tick things off, signed in or not. */
export function SharedListPage({ token, askedWeek }: { token: string; askedWeek: string | null }) {
  const place = useMemo(() => sharedPlace(token), [token]);
  const kept = useOfflineList(place);
  // This week is the phone's, so it is only known once the page runs there.
  const today = useSyncExternalStore(noChange, localToday, () => null);
  const [picked, setPicked] = useState(askedWeek);
  const week = picked ?? (today && mondayOf(today));
  const [list, setList] = useState<SharedList | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);
  // The week on screen, for answers that arrive after it changed.
  const shown = useRef(week);

  const accept = useCallback(
    (next: SharedList) => {
      // An answer for a week no longer on screen is dropped.
      if (next.week !== shown.current) return;
      setList(next);
      setOffline(false);
      saveList(next, true, mondayOf(localToday()), new Date(), place);
    },
    [place],
  );

  const load = useCallback(
    (target: string) =>
      call("GET", `/api/list/${token}?week=${target}`).then(
        (next) => {
          accept(next);
          setFailure((current) => (current?.gone ? null : current));
        },
        (error: unknown) => {
          if (error instanceof Unreachable) setOffline(true);
          else setFailure(failureOf(error));
        },
      ),
    [accept, token],
  );

  // The week in the address, so the link opened again shows the same one.
  useEffect(() => {
    if (!week) return;
    shown.current = week;
    const url = new URL(window.location.href);
    if (url.searchParams.get("week") !== week) {
      url.searchParams.set("week", week);
      window.history.replaceState(null, "", url);
    }
    void load(week);
  }, [load, week]);

  // Ticks kept on this phone go as soon as the app can be reached; then the list is read again.
  const waiting = kept.ticks.length > 0;
  useEffect(() => {
    const again = () => {
      if (document.visibilityState !== "visible" || !shown.current) return;
      const target = shown.current;
      void sendTicks(place).then(() => load(target));
    };
    const timer = setInterval(again, REFRESH_MS);
    window.addEventListener("online", again);
    document.addEventListener("visibilitychange", again);
    if (waiting) again();
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", again);
      document.removeEventListener("visibilitychange", again);
    };
  }, [load, place, waiting]);

  const tick = async (item: SavedItem, purchasedGrams?: number) => {
    if (!week) return;
    const body = { checked: !item.checked, today: localToday(), purchasedGrams };
    const saved: Tick = { id: item.id, name: item.name, ...body };
    // An earlier tick of this item may be on its way. This one goes after it, never before.
    if (offline || readTicks(place).some(({ id }) => id === item.id)) {
      if (addTick(saved, place) && !offline) void sendTicks(place).then(() => load(week));
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      accept(await call("PATCH", `/api/list/${token}/items/${item.id}`, body));
    } catch (error) {
      if (error instanceof Unreachable) {
        setOffline(true);
        addTick(saved, place);
      } else {
        setFailure(failureOf(error));
        void load(week);
      }
    } finally {
      setBusy(false);
    }
  };

  // With no signal, the copy this phone kept of the same week.
  const source =
    list && list.week === week
      ? { units: list.units, planned: list.planned, items: list.shopping as SavedItem[] }
      : offline && kept.list && kept.list.week === week
        ? { units: kept.list.units, planned: true, items: kept.list.items }
        : null;
  const items = source ? withTicks(source.items, kept.ticks) : [];
  const units = source?.units ?? "us";
  const go = (offset: number) => week && setPicked(addDays(week, offset));
  const gone = failure?.gone;

  return (
    <div className="book" data-spread="false">
      <div className="leaf">
        <header className="mast !justify-center">
          <span className="wordmark">Déjeuner</span>
        </header>
        <main className="leaf-scroll" id="main">
          <div className="page-head plain">
            <div>
              <h1>Shopping List</h1>
              {!gone && <p>Shared with you</p>}
            </div>
          </div>
          {gone ? (
            <p>{failure.message}</p>
          ) : (
            <section className="flex flex-col gap-1">
              {items.length > 0 && (
                <div className="basket">
                  <Image src={BASKET_PAINTING} alt="" unoptimized loading="eager" sizes="300px" />
                </div>
              )}
              {offline && (
                <p role="status">
                  You&apos;re offline.{" "}
                  {kept.ticks.length
                    ? `${kept.ticks.length} ${kept.ticks.length === 1 ? "tick is" : "ticks are"} kept on this phone and will be sent when you're back online.`
                    : source
                      ? "You can still tick things off."
                      : "Open this list once while you're online, and it will be here when you have no signal."}
                </p>
              )}
              {kept.missed.length > 0 && (
                <Notice>
                  The list changed while you were offline, so these weren&apos;t ticked off: {kept.missed.join(", ")}.{" "}
                  <button type="button" className="link" onClick={() => clearMissed(place)}>
                    Dismiss
                  </button>
                </Notice>
              )}
              {failure && (
                <p role="alert" className="text-red-800">
                  {failure.message}
                </p>
              )}
              {!source ? (
                !offline && <p className="quiet">Loading the list…</p>
              ) : items.length ? (
                <>
                  <p className="quiet text-center border-b border-stone-200 pb-2">
                    {items.filter((item) => !item.checked).length} of {items.length} left to pick up
                  </p>
                  <ShoppingRows
                    items={items}
                    units={units}
                    disabled={busy}
                    onTick={(item) => void tick(item)}
                    extra={(item) =>
                      item.uncertain && !offline && <EditPurchase units={units} disabled={busy} onBuy={(grams) => void tick(item, grams)} />
                    }
                  />
                  <p className="quiet">Tick what you&apos;ve bought. Everyone with this link sees the same list.</p>
                </>
              ) : (
                <p>{source.planned ? "Nothing to buy this week." : "Nothing on the list for this week yet."}</p>
              )}
              <div className="day-tabs">
                <button type="button" className="counter-button" aria-label="Previous week" disabled={busy || !week} onClick={() => go(-7)}>
                  <Icon name="prev" size={16} />
                </button>
                <h2 className="text-[20px]">{week ? range(week) : ""}</h2>
                <button type="button" className="counter-button" aria-label="Next week" disabled={busy || !week} onClick={() => go(7)}>
                  <Icon name="next" size={16} />
                </button>
              </div>
            </section>
          )}
        </main>
      </div>
    </div>
  );
}
