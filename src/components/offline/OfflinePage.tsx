"use client";

import { useEffect, useMemo, useSyncExternalStore } from "react";
import { ShoppingRows } from "@/components/plan/ShoppingRows";
import { addTick, OWN, sharedPlace, withTicks, type SavedItem } from "@/lib/offline-list";
import { addDays, formatDate, localToday } from "@/lib/pantry/amounts";
import { useOfflineList } from "./useOfflineList";

/** Back to the page that couldn't load, or the week. Only ever an address in this app. */
function goBack() {
  const from = new URLSearchParams(window.location.search).get("from") ?? "/";
  const target = new URL(from, window.location.origin);
  window.location.replace(target.origin === window.location.origin ? target.href : "/");
}

const noChange = () => () => {};
const SHARED_FROM = /^\/list\/([A-Za-z0-9_-]{43})(?:[?#]|$)/;

const waitingText = (count: number) => `${count} ${count === 1 ? "tick is" : "ticks are"} kept on this phone and will be sent when you're back online.`;

/** What the app shows with no signal: the shopping list as it was last seen, still tickable. */
export function OfflinePage() {
  // Sent here from a list shared by link, it shows that list, as this phone kept it.
  const from = useSyncExternalStore(noChange, () => new URLSearchParams(window.location.search).get("from") ?? "", () => null);
  const token = from === null ? null : SHARED_FROM.exec(from)?.[1];
  const place = useMemo(() => (token ? sharedPlace(token) : OWN), [token]);
  const offline = useOfflineList(place);
  const ready = offline.ready && from !== null;
  const { list, ticks } = offline;
  useEffect(() => {
    window.addEventListener("online", goBack);
    return () => window.removeEventListener("online", goBack);
  }, []);

  const items = list ? withTicks(list.items, ticks) : [];
  const tick = (item: SavedItem) => addTick({ id: item.id, name: item.name, checked: !item.checked, today: localToday() }, place);

  return (
    <div className="book" data-spread="false">
      <div className="leaf">
        <header className="mast !justify-center">
          <span className="wordmark">Déjeuner</span>
        </header>
        <main className="leaf-scroll" id="main">
          <div className="page-head plain">
            <div>
              <h1>{items.length ? "Shopping List" : "You're offline"}</h1>
              {list && items.length > 0 && (
                <p>
                  {formatDate(list.week)} – {formatDate(addDays(list.week, 6))}
                </p>
              )}
            </div>
          </div>
          {ready &&
            (list && items.length ? (
              <div className="flex flex-col gap-1">
                <p role="status">
                  You&apos;re offline. {ticks.length ? waitingText(ticks.length) : "You can still tick things off."}
                </p>
                <p className="quiet border-b border-stone-200 pb-2">
                  {items.filter((item) => !item.checked).length} of {items.length} left to pick up · Saved{" "}
                  {new Date(list.savedAt).toLocaleString("en-US", { weekday: "long", hour: "numeric", minute: "2-digit" })}
                </p>
                <ShoppingRows items={items} units={list.units} disabled={false} onTick={tick} />
              </div>
            ) : (
              <p>
                {list
                  ? "There's nothing on your saved shopping list."
                  : token
                    ? "Open this shared list once while you're online, and it will be here when you have no signal."
                    : "Open your Shopping List once while you're online, and it will be here when you have no signal."}
              </p>
            ))}
        </main>
        <div className="leaf-bar">
          <div className="leaf-end">
            <button type="button" className="link" onClick={goBack}>
              Try again
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
