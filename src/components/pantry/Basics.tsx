"use client";

import { useState, type ReactNode } from "react";
import { Status } from "@/components/Status";
import { buttonClass, LoadFailed, Sheet, Toggle } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import type { BasicsState } from "@/lib/pantry/basics";
import { basicEntries } from "@/lib/pantry/basics-match";
import { sectionColor } from "@/lib/pantry/section-colors";
import { CATEGORY_LABELS, STOCK_LABELS, STOCK_LEVELS, type PantryItem } from "@/lib/pantry/types";
import type { PantryStore } from "./usePantry";

const URL = "/api/pantry/basics";

/** The kitchen basics and whether to ask about them. */
export function useBasics() {
  return useServerState<BasicsState | null>(null, URL);
}

type BasicsStore = ReturnType<typeof useBasics>;

function BasicsFailed({ store }: { store: BasicsStore }) {
  return (
    <LoadFailed what="Your kitchen basics" disabled={store.disabled} onRetry={() => void store.send("GET", URL, undefined, "Loading…")} />
  );
}

/**
 * The one-time question before a first shopping list. It never stands in the way: Skip, Close and
 * Escape all put it away for good, and planning doesn't wait for it. `hidden` keeps it off a week
 * that is being planned.
 *
 * `sheet` is the question itself, and `note` what the page under it has to say: that the basics
 * were added, or didn't load. The page places the note where it can be seen.
 */
export function useBasicsQuestion(hidden: boolean): { sheet: ReactNode; note: ReactNode } {
  const store = useBasics();
  const [closed, setClosed] = useState(false);
  const [have, setHave] = useState<string[]>([]);
  const [added, setAdded] = useState(0);
  const state = store.value;

  if (hidden) return { sheet: null, note: null };
  if (!state) return { sheet: null, note: store.ready ? <BasicsFailed store={store} /> : null };

  function skip() {
    setClosed(true);
    // A save already on its way answers the question itself.
    if (!store.busy) void store.send("POST", URL, { have: [] }, "");
  }
  const save = () =>
    void store.send("POST", URL, { have }, "Adding them to your pantry…", () => setAdded(have.length));
  const flip = (name: string) =>
    setHave((chosen) => (chosen.includes(name) ? chosen.filter((other) => other !== name) : [...chosen, name]));
  const groups = [...new Set(state.basics.map((basic) => basic.category))];

  const note = added > 0 && (
    <p role="status">
      Added {added} {added === 1 ? "basic" : "basics"} to your pantry.
    </p>
  );
  const sheet = (
    <>
      <Sheet open={state.needed && !closed} onClose={skip} kicker="Plan my week" title="Which basics do you already have?">
        <p>Choose what is at home, so your shopping list doesn&apos;t ask you to buy it.</p>
        {groups.map((category) => (
          <section key={category} className="mt-3">
            <h3 className="section-head !mt-0" style={{ color: sectionColor(category) }}>
              {CATEGORY_LABELS[category]}
            </h3>
            <div role="group" aria-label={CATEGORY_LABELS[category]} className="flex flex-wrap gap-2">
              {state.basics
                .filter((basic) => basic.category === category)
                .map((basic) => (
                  <Toggle key={basic.name} pressed={have.includes(basic.name)} disabled={store.busy !== null} onClick={() => flip(basic.name)}>
                    <span className="inline-block first-letter:uppercase">{basic.name}</span>
                  </Toggle>
                ))}
            </div>
          </section>
        ))}
        <div className="mt-4">
          <Status store={store} inline />
        </div>
        <div className="mt-3 flex items-center justify-between gap-3">
          <button type="button" className="link" onClick={skip}>
            Skip
          </button>
          <button type="button" className={buttonClass.primary} disabled={store.disabled || !have.length} onClick={save}>
            Add to pantry
          </button>
        </div>
      </Sheet>
      {/* Only a skip that couldn't be saved is left to report once the sheet has gone. */}
      {closed && <Status store={store} />}
    </>
  );
  return { sheet, note };
}

/**
 * The same basics on the pantry page. Tapping one that isn't listed adds it as a staple that is
 * in; tapping a staple moves it on through in, low and out; a measured amount opens its editor.
 */
export function BasicsGroup({
  basics,
  store,
  onEdit,
}: {
  basics: BasicsStore;
  store: PantryStore;
  onEdit: (item: PantryItem) => void;
}) {
  function tap(name: string, category: BasicsState["basics"][number]["category"], item: PantryItem | null) {
    if (!item) {
      const staple = { name, category, kind: "staple", qty: null, unit: null, grams: null, status: "in", useBy: null };
      void store.send("POST", "/api/pantry", { source: "manual", items: [staple] });
    } else if (item.kind === "staple") {
      const status = STOCK_LEVELS[(STOCK_LEVELS.indexOf(item.status) + 1) % STOCK_LEVELS.length];
      void store.send("PATCH", `/api/pantry/${item.id}`, { status });
    } else {
      onEdit(item);
    }
  }

  const listed = basics.value?.basics ?? [];
  const entries = basicEntries(
    listed.map((basic) => basic.name),
    store.pantry.items,
  );

  return (
    <>
      <h2 className="section-head !mt-3" style={{ color: sectionColor("spices") }}>
        Basics
      </h2>
      {basics.value ? (
        <>
          <p className="quiet">Tap one to add it, or to change it between in, low and out.</p>
          <ul aria-label="Basics">
            {listed.map((basic, index) => {
              const item = entries[index];
              return (
                <li key={basic.name}>
                  <button type="button" className="row !py-1.5" disabled={store.disabled} onClick={() => tap(basic.name, basic.category, item)}>
                    <span className="main">
                      <span className="block first-letter:uppercase">{basic.name}</span>
                    </span>
                    <span className="qty">{item ? STOCK_LABELS[item.status] : "Not listed"}</span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : (
        basics.ready && <BasicsFailed store={basics} />
      )}
    </>
  );
}
