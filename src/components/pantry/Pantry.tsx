"use client";

import Image from "next/image";
import Link from "next/link";
import { useLayoutEffect, useRef, useState } from "react";
import { SCENE_PAINTINGS } from "@/art";
import { Dish } from "@/components/Painting";
import { MakePanel } from "@/components/prep/MakePanel";
import { usePrep, type PrepStore } from "@/components/prep/usePrep";
import { ActionBar } from "@/components/shell/ActionBar";
import { useNotebook, useSpread } from "@/components/shell/context";
import { Icon } from "@/components/shell/Icons";
import { useRefreshWhenSaved } from "@/components/shell/sync";
import { Status } from "@/components/Status";
import { buttonClass, focusFirstInvalid, LoadFailed, Notice, PageHead, Sheet, Toggle, Tools } from "@/components/ui";
import { addDays, formatAmount, formatDate, localToday } from "@/lib/pantry/amounts";
import { sectionColor } from "@/lib/pantry/section-colors";
import { CATEGORIES, CATEGORY_LABELS, STOCK_LABELS, STOCK_LEVELS, type PantryItem, type PantryState } from "@/lib/pantry/types";
import { BasicsGroup, useBasics } from "./Basics";
import { describeAmount, UseBy } from "./describe";
import { Intake, type IntakeMode } from "./Intake";
import { ItemFields, itemForm, readItemForm, stillWrong, type ItemErrors, type ItemForm } from "./ItemFields";
import { usePantry, type PantryStore } from "./usePantry";

type View = "pantry" | "staples" | "dates" | "edit" | { type: "edit" | "details"; id: number };

function ItemEditor({ store, item, onClose }: { store: PantryStore; item: PantryItem; onClose: () => void }) {
  const [form, setForm] = useState<ItemForm>(() => itemForm(item));
  const [errors, setErrors] = useState<ItemErrors>({});
  const [deleting, setDeleting] = useState(false);
  const root = useRef<HTMLDivElement>(null);

  async function save() {
    const read = readItemForm(form, item);
    if ("errors" in read) {
      setErrors(read.errors);
      requestAnimationFrame(() => focusFirstInvalid(root.current));
      return;
    }
    setErrors({});
    await store.send("PATCH", `/api/pantry/${item.id}`, read.item, "Saving…", onClose);
  }

  if (deleting) return (
    <>
      <PageHead kicker="Pantry" title="Delete item" dish={3} />
      <p className="row"><span className="main">{item.name}</span><span className="qty">{describeAmount(item, store.pantry.units)}</span></p>
      <div className="flex flex-col items-start">
        <button type="button" className="link" disabled={store.disabled} onClick={() => {
          store.setFailure(null);
          setDeleting(false);
        }}>Cancel</button>
        <button type="button" className="link danger" disabled={store.disabled}
          onClick={() => void store.send("DELETE", `/api/pantry/${item.id}`, undefined, "Removing…", onClose)}>
          Tap again to delete
        </button>
      </div>
      <PantryBar onClose={onClose} />
    </>
  );

  return (
    <div ref={root}>
      <PageHead kicker="Pantry" title={item.kind === "staple" ? "Edit staple" : "Edit item"} dish={3} />
      <ItemFields form={form} base={item} errors={errors}
        onChange={(next) => { setErrors((current) => stillWrong(current, form, next)); setForm(next); }} />
      <button type="button" className="link" disabled={store.disabled} onClick={() => {
        root.current?.closest(".leaf-scroll")?.scrollTo({ top: 0 });
        setDeleting(true);
      }}>Delete</button>
      <ActionBar>
        <button type="button" className="link" disabled={store.disabled} onClick={onClose}>Cancel</button>
        <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => void save()}>Save changes</button>
      </ActionBar>
    </div>
  );
}

function PantryBar({ onClose }: { onClose: () => void }) {
  const spread = useSpread();
  return (
    <ActionBar>
      <button type="button" className="link" onClick={onClose}>Pantry</button>
      {!spread && <Link className="link" href="/shopping">Shopping List</Link>}
    </ActionBar>
  );
}

function Details({ item, prep, today, edit, close }: {
  item: PantryItem; prep: PrepStore; today?: string; edit: () => void; close: () => void;
}) {
  const from = item.madeFrom!;
  const batch = prep.prep?.batches.find((entry) => entry.id === from.batchId);
  const ready = from.kind === "ferment" && from.readyOn && today && from.readyOn <= today;
  return (
    <>
      <PageHead kicker="Pantry" title={ready ? "Ferment · Ready" : "Made from · Batch details"} dish={3} />
      <h2 className="section-head first-letter:uppercase">{item.name}</h2>
      <div className="row">
        <div className="main">
          Made from {from.inputs.map((input) => input.name).join(", ")}
          <small>
            {from.madeOn && `${from.kind === "ferment" ? "Started" : "Made"} ${formatDate(from.madeOn)} · `}
            {from.readyOn && `Ready on ${formatDate(from.readyOn)} · `}
            <UseBy date={item.useBy} today={today} />
          </small>
        </div>
        <span className="qty">{describeAmount(item, prep.units)}</span>
      </div>
      {from.readyOn && <p className="quiet">These dates don’t certify that a batch is safe.</p>}
      {ready && <Notice tone="good">Ready{batch?.storage && ` · In the ${batch.storage}`}{item.useBy && ` · Use by ${formatDate(item.useBy)}`}</Notice>}
      {from.inputs.map((input, index) => (
        <div className="row" key={index}>
          <span className="main first-letter:uppercase">{input.name}</span>
          {input.qty !== null && input.unit && <span className="qty">{formatAmount(input.qty, input.unit, prep.units)}</span>}
        </div>
      ))}
      {from.ratio !== null && from.ratio > 0 && <p className="row">
        <span className="main">Cooked-to-dry ratio</span><span className="qty">{Number(from.ratio.toFixed(3))}</span>
      </p>}
      <Link className="row" href={`/prep?batch=${from.batchId}`}><span className="main">Prep</span><Icon name="next" /></Link>
      <Tools>
        <button className="link" type="button" onClick={edit}>Edit item</button>
        {batch?.status === "made" && <button className="link" disabled={prep.disabled} type="button"
          onClick={() => void prep.send("DELETE", prep.at(`/api/prep/batches/${batch.id}/make`), undefined, "Putting it back…", close)}>Undo</button>}
      </Tools>
      <PantryBar onClose={close} />
    </>
  );
}

export function Pantry({ initial, initialMode }: { initial: PantryState; initialMode: IntakeMode | null }) {
  const store = usePantry(initial);
  const prep = usePrep();
  const basics = useBasics();
  const [view, setView] = useState<View>("pantry");
  const [adding, setAdding] = useState(false);
  const [making, setMaking] = useState<number | null>(null);
  const { items } = store.pantry;
  const batch = prep.prep?.batches.find((entry) => entry.id === making && entry.status === "planned");
  const planned = prep.prep?.batches.filter((entry) => entry.status === "planned") ?? [];
  const selected = typeof view === "object" && items.find((entry) => entry.id === view.id);
  const today = store.ready ? localToday() : undefined;
  const waiting = (item: PantryItem) => Boolean(item.madeFrom?.readyOn && today && item.madeFrom.readyOn > today);
  const shelf = items.filter((item) => !item.madeFrom);
  const empty = !items.length && !planned.length;
  const body = useNotebook()?.left.body;
  const spread = useSpread();
  useLayoutEffect(() => { body?.scrollTo({ top: 0 }); }, [body, view]);

  const refresh = () => void store.send("GET", "/api/pantry", undefined, "");
  useRefreshWhenSaved("/api/plan", refresh);
  useRefreshWhenSaved("/api/prep/batches/", refresh);
  const close = () => {
    store.setFailure(null);
    prep.setFailure(null);
    setView("pantry");
  };
  const closeFood = () => {
    if (store.busy) return;
    store.setFailure(null);
    setAdding(false);
  };

  function rows(group: PantryItem[], label: string) {
    if (!group.length) return null;
    return (
      <ul aria-label={label}>
        {group.map((item) => (
          <li key={item.id}>
            <button type="button" className="row !py-1.5" disabled={store.disabled}
              onClick={() => setView({ type: item.madeFrom && view !== "edit" ? "details" : "edit", id: item.id })}>
              <span className="main">
                <span className="block first-letter:uppercase">{item.name}</span>
                {item.madeFrom && (
                  <small>
                    Made from {item.madeFrom.inputs.map((input) => input.name).join(", ")}
                    {item.madeFrom.readyOn && ` · Ready on ${formatDate(item.madeFrom.readyOn)}`}
                  </small>
                )}
                {(item.useBy || view === "dates") && <small><UseBy date={item.useBy} today={today} /></small>}
              </span>
              <span className="qty">{describeAmount(item, store.pantry.units)}</span>
            </button>
          </li>
        ))}
      </ul>
    );
  }

  const content = () => {
    if (selected && typeof view === "object") {
      if (view.type === "details" && selected.madeFrom) return (
        <Details item={selected} prep={prep} today={today} edit={() => setView({ type: "edit", id: selected.id })} close={close} />
      );
      return <ItemEditor key={selected.id} store={store} item={selected} onClose={close} />;
    }
    if (view === "staples") return (
      <>
        <PageHead kicker="Pantry" title="Staples" dish={3} />
        {!items.some((item) => item.kind === "staple") && <p className="quiet">No staples yet.</p>}
        {items.filter((item) => item.kind === "staple").map((item) => (
          <section key={item.id}>
            <h2 className="section-head first-letter:uppercase">{item.name}</h2>
            <div className="flex gap-2" role="group" aria-label={`Stock of ${item.name}`}>
              {STOCK_LEVELS.map((level) => (
                <Toggle key={level} pressed={item.status === level} disabled={store.disabled}
                  onClick={() => void store.send("PATCH", `/api/pantry/${item.id}`, { status: level })}>
                  {STOCK_LABELS[level]}
                </Toggle>
              ))}
            </div>
          </section>
        ))}
        <button className="row mt-3" type="button" onClick={() => setView("edit")}><span className="main">Edit</span><Icon name="next" /></button>
        <Link className="row" href="/shopping?view=restock"><span className="main">Shopping List<small>Low and out · Restock</small></span><Icon name="next" /></Link>
        <PantryBar onClose={close} />
      </>
    );
    if (view === "dates" || view === "edit") return (
      <>
        <PageHead kicker="Pantry" title={view === "dates" ? "Use by and ready dates" : "Edit item"} dish={3} />
        {CATEGORIES.map((category) => {
          const group = shelf.filter((item) => item.category === category);
          if (!group.length) return null;
          return (
            <section key={category}>
              <h2 className="section-head" style={{ color: sectionColor(category) }}>{CATEGORY_LABELS[category]}</h2>
              {rows(group, CATEGORY_LABELS[category])}
            </section>
          );
        })}
        {items.some((item) => item.madeFrom) && <>
          <h2 className="section-head text-[var(--iris)]">Batch preps</h2>
          {rows(items.filter((item) => item.madeFrom), "Batch preps")}
        </>}
        {view === "dates" && <button className="row" type="button" onClick={() => setView("edit")}><span className="main">Edit</span><Icon name="next" /></button>}
        <PantryBar onClose={close} />
      </>
    );

    return (
      <>
        <h1 className="sr-only">Pantry</h1>
        {empty ? (
          <>
            <PageHead kicker="Pantry" title="Empty pantry" dish={3} level={2} />
            <p className="text-stone-600">Your pantry is empty. Add what you have below.</p>
            <Dish n={3} size={170} className="mx-auto mt-5" />
          </>
        ) : (
          <>
            {/* The facing page is headed Shopping List, so this one says what it is. */}
            {spread && <p className="kicker pb-1 !text-[var(--muted)]">Pantry</p>}
            <Image src={SCENE_PAINTINGS[11]} alt="" unoptimized loading="eager" className="scene-front !mx-0 !h-[154px] !w-full border-b border-stone-200 object-cover" />
            <Tools>
              <button type="button" className="link" onClick={() => setView("staples")}>Staples</button>
              <button type="button" className="link" onClick={() => setView("dates")}>Use by</button>
              <button type="button" className="link" onClick={() => setView("edit")}>Edit item</button>
            </Tools>
            <h2 className="section-head !mt-3" style={{ color: sectionColor("produce") }}>Ready to use</h2>
            {rows(items.filter((item) => item.madeFrom && !waiting(item)), "Ready to use") ?? <p className="quiet">No prepared food yet.</p>}
            <h2 className="section-head !mt-3" style={{ color: sectionColor("dairy_eggs") }}>Batch preps</h2>
            {planned.map((entry) => {
              const ferment = entry.recipe.kind === "ferment";
              const day = entry.prepDate === today ? "today" : formatDate(entry.prepDate);
              return (
                <div className="row !py-1" key={entry.id}>
                  <Link className="main flex min-h-11 flex-col justify-center" href={`/prep?batch=${entry.id}`}>
                    {entry.recipe.name}
                    <small>{ferment ? `Start ${day} · Ready ${formatDate(addDays(entry.prepDate, entry.recipe.readyDays))}` : `Planned for ${day}`}</small>
                    {entry.breaks.map((line) => <span key={line} className="text-sm text-red-700">{line}</span>)}
                  </Link>
                  <button type="button" className="link" disabled={prep.disabled || store.disabled}
                    onClick={() => setMaking(entry.id)}>{ferment ? "Started it" : "Made it"}</button>
                </div>
              );
            })}
            {rows(items.filter(waiting), "Batch preps")}
            {!planned.length && !items.some(waiting) && <Link className="link" href="/prep">Plan a batch</Link>}
            <h2 className="section-head !mt-3" style={{ color: sectionColor("bakery") }}>On the shelf</h2>
            {rows(shelf, "On the shelf")}
          </>
        )}
        <BasicsGroup basics={basics} store={store} onEdit={(item) => setView({ type: "edit", id: item.id })} />
        {prep.ready && !prep.prep && <LoadFailed what="Your preps" disabled={prep.disabled} onRetry={() => void prep.send("GET", prep.url, undefined, "Loading…")} />}
        <ActionBar>
          <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => setAdding(true)}>
            <span aria-hidden="true">＋ </span>Add food
          </button>
          {!spread && <Link className="link" href="/shopping"><Icon name="basket" />Shopping List</Link>}
        </ActionBar>
      </>
    );
  };

  return (
    <>
      {content()}
      {adding ? (
        <Sheet open kicker="Pantry" title="Add food" onClose={closeFood}>
          <Intake store={store} initialMode={initialMode} onReviewing={() => {}} inSheet onClose={closeFood} />
          <Status store={store} inline />
        </Sheet>
      ) : <Status store={store} />}
      {batch
        ? <MakePanel store={prep} batch={batch} onClose={() => setMaking(null)} />
        : prep.prep && <Status store={prep} />}
    </>
  );
}
