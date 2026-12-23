"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Dish } from "@/components/Painting";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, Notice } from "@/components/ui";
import { paintingsFor } from "@/lib/art";
import type { SwapList } from "@/lib/plan/swap";
import type { MealView, PlanState } from "@/lib/plan/types";
import type { PlanStore } from "./Week";

const PAGE = 20;

export function SwapPicker({ store, meal, close, onSaving, somethingNew, typeOwn }: {
  store: PlanStore;
  meal: MealView;
  close: () => void;
  onSaving: (busy: boolean) => void;
  somethingNew: () => void;
  /** Left out where no dish can be typed in. */
  typeOwn?: false | (() => void);
}) {
  const dinner = meal.kind === "leftover";
  const url = `/api/plan/meals/${meal.id}/swap${dinner ? "?dinner=1" : ""}`;
  const [list, setList] = useState<SwapList | null>(null);
  const [limit, setLimit] = useState(PAGE);
  const [attempt, setAttempt] = useState(0);
  const [stale, setStale] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const top = useRef<HTMLDivElement>(null);
  const request = store.request;
  useEffect(() => {
    let active = true;
    void request<SwapList>("GET", url).then(
      data => { if (active) setList(data); },
      () => { if (active) setFailed("load"); },
    );
    return () => { active = false; };
    // The store recreates its request helper on every render. Fetch only on open or retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [url, attempt]);

  function reload() {
    setFailed(null);
    setList(null);
    setLimit(PAGE);
    setAttempt(n => n + 1);
  }

  async function choose(key: string) {
    if (pending.current || store.disabled) return;
    pending.current = true;
    setSaving(true);
    onSaving(true);
    setFailed(null);
    setStale(false);
    top.current?.closest(".sheet")?.scrollTo(0, 0);
    try {
      const next = await request<PlanState>("POST", url, { choice: key });
      store.accept(next);
      close();
    } catch (error) {
      if (error instanceof Error && "status" in error && error.status === 409) {
        setStale(true);
        reload();
      } else setFailed(key);
    } finally {
      pending.current = false;
      setSaving(false);
      onSaving(false);
    }
  }

  const first = list?.eligible[0];
  const disabled = saving || store.disabled;
  const paintings = paintingsFor((list?.eligible ?? []).map((option) => option.painting));
  return (
    <div className="swap-picker" ref={top}>
      {failed && <>
        <Notice tone="bad">{failed === "load" ? "Couldn’t load recipes." : "Couldn’t change this meal. Your plan is unchanged."}</Notice>
        <button type="button" className="link" onClick={() => failed === "load" ? reload() : void choose(failed)}>Try again</button>
      </>}
      {stale && <Notice role="alert">That recipe no longer fits. Check the updated list and choose again.</Notice>}
      {(saving || (!list && !failed)) && <div className="flex flex-col gap-4">
        <p className="quiet" role="status">{saving ? "Finding another meal…" : "Loading recipes…"}</p>
        <progress aria-label={saving ? "Saving" : "Loading"} />
      </div>}
      {typeOwn && !saving && (
        <button type="button" className="row" disabled={disabled} onClick={typeOwn}>
          <span className="main">
            Type your own dish<span className="block quiet">AI writes the recipe card when you save</span>
          </span>
          <Icon name="next" size={16} />
        </button>
      )}
      {list && !saving && (first ? <>
        <div className="flex justify-center py-2">
          <button type="button" className={buttonClass.primary} disabled={disabled} onClick={() => void choose(first.key)}>Choose for me</button>
        </div>
        <h3>Recipe library</h3>
        {list.eligible.slice(0, limit).map((option, index) => (
          <button key={option.key} type="button" className="row" disabled={disabled} onClick={() => void choose(option.key)}>
            <Dish n={paintings[index]} size={72} />
            <span className="main">
              <span className="swap-title">{option.title}</span>
              <span className="quiet block">{option.minutes === null ? "Time unknown" : `${option.minutes} min`} · {option.reason}</span>
            </span>
            <Icon name="next" size={16} />
          </button>
        ))}
        {list.eligible.length > limit && <button type="button" className="link" disabled={disabled} onClick={() => setLimit(limit + PAGE)}>Show more</button>}
      </> : <>
        <Notice>No meals fit these rules.</Notice>
        <div className="tools">
          <button type="button" className="link" onClick={somethingNew}>Something new</button>
          <Link className="link" href="/library">Recipe library</Link>
        </div>
      </>)}
      {list && !saving && <section aria-label="Excluded">
        <h3>Excluded</h3>
        {list.excluded.map((item, index) => (
          <div key={index} className="swap-exclusion">
            {item.title}
            <span className="quiet block">{item.reason}</span>
          </div>
        ))}
        {!list.excluded.length && <p className="quiet">No recipes excluded.</p>}
        {list.remaining > 0 && <p className="quiet pt-2">{list.remaining} more excluded</p>}
      </section>}
    </div>
  );
}
