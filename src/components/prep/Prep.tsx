"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import { Dish } from "@/components/Painting";
import { ActionBar } from "@/components/shell/ActionBar";
import { useNotebook, useSpread } from "@/components/shell/context";
import { Icon } from "@/components/shell/Icons";
import { RecordView } from "@/components/shell/Record";
import { Status } from "@/components/Status";
import {
  buttonClass, ConfirmButton, Field, focusFirstInvalid, inputClass, LoadFailed, Notice, PageHead, Tools,
} from "@/components/ui";
import { readNumber } from "@/lib/number-input";
import { addDays, formatAmount, formatDate, formatWeight, localToday } from "@/lib/pantry/amounts";
import { dayName, weekDates } from "@/lib/plan/week";
import {
  METHOD_LABELS, PREP_KIND_LABELS, PREP_KINDS, PREP_LIMITS,
  type BatchView, type PrepInput, type PrepKind, type TemplateView,
} from "@/lib/prep/types";
import { Editor } from "./Editor";
import { formatKeeping, formatTime, formatYield } from "./format";
import { MakePanel } from "./MakePanel";
import { usePrep, type PrepStore } from "./usePrep";

const painting = (kind: PrepKind) => kind === "ferment" || kind === "pickle" ? 3 : 9;
const batches = (scale: number) => scale === 1 ? "1 batch" : `${scale} batches`;
const shortDay = (date: string) => formatDate(date).replace(/, \d{4}$/, "");

function Inputs({ inputs, scale = 1, store, name }: { inputs: PrepInput[]; scale?: number; store: PrepStore; name: string }) {
  return (
    <ul aria-label={`Inputs for ${name}`}>
      {inputs.map((input, index) => (
        <li className="row" key={index}>
          <span className="main first-letter:uppercase">{input.name}</span>
          {input.qty !== null && input.unit !== null && (
            <span className="qty">{formatAmount(input.qty * scale, input.unit, store.units)}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Warnings({ breaks, warning, safety }: Pick<BatchView, "breaks" | "warning" | "safety">) {
  return (
    <>
      {breaks.map((line) => <Notice key={line} tone="bad">{line}</Notice>)}
      {warning && <Notice>{warning}</Notice>}
      {safety && <p className="quiet">{safety}</p>}
    </>
  );
}

function useSize(initial: number) {
  const [typed, setTyped] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const shown = typed ?? String(initial);
  const read = readNumber(shown, { what: "the number of batches", min: PREP_LIMITS.minScale, max: PREP_LIMITS.maxScale });
  return {
    field: (
      <div ref={root}>
        <Field label="Batches" error={error}>
          <input className={inputClass} inputMode="decimal" value={shown}
            onChange={(event) => { setTyped(event.target.value); setError(null); }} />
        </Field>
      </div>
    ),
    changed: typed !== null,
    reset: () => setTyped(null),
    scale: "value" in read ? read.value : initial,
    submit(save: (scale: number) => void) {
      if ("value" in read) return save(read.value);
      setError(read.error);
      requestAnimationFrame(() => focusFirstInvalid(root.current));
    },
  };
}

type RecordProps = { store: PrepStore; close: () => void };

function PlannedBatch({ store, batch, close, startMaking, removed }: RecordProps & { batch: BatchView; startMaking: boolean; removed: () => void }) {
  const [making, setMaking] = useState(startMaking);
  const [removing, setRemoving] = useState(false);
  const size = useSize(batch.scale);
  const { recipe } = batch;
  const ferment = recipe.kind === "ferment";
  const url = store.at(`/api/prep/batches/${batch.id}`);
  // With two pages the Prep list is beside, so no button leads back to it.
  const spread = useSpread();
  const back = spread ? <span /> : <button type="button" className="link" disabled={store.disabled} onClick={close}>Prep</button>;

  if (removing) return (
    <>
      <PageHead kicker="Prep" title="Remove batch" dish={painting(recipe.kind)} />
      <h2 className="section-head">{recipe.name}</h2>
      <p className="quiet mb-3">{batches(batch.scale)} · {dayName(batch.prepDate)}, {shortDay(batch.prepDate)}</p>
      <Notice>Its ingredients will come off the shopping list.</Notice>
      <div className="mt-3 flex flex-col items-start gap-2">
        <button type="button" className={`${buttonClass.primary} self-center`} disabled={store.disabled}
          onClick={() => void store.send("DELETE", url, undefined, "Removing…", removed)}>Remove batch</button>
        <button type="button" className="link" disabled={store.disabled} onClick={() => {
          store.setFailure(null);
          setRemoving(false);
        }}>Cancel</button>
      </div>
      {!spread && <ActionBar>{back}</ActionBar>}
      <Status store={store} />
    </>
  );

  return (
    <>
      <PageHead kicker="Prep" title={recipe.name} dish={painting(recipe.kind)} />
      <div className="flex flex-col gap-3">
        <p className="quiet">
          {batches(batch.scale)} · {formatYield(recipe, store.units)} · {formatTime(recipe)}
          {recipe.method !== "none" && ` · ${METHOD_LABELS[recipe.method]}`}
          {ferment && ` · Ready ${shortDay(addDays(batch.prepDate, recipe.readyDays))}`}
        </p>
        {batch.week !== store.week && <Notice>On the shopping list for the week of {formatDate(batch.week)}.</Notice>}
        {batch.missing.length
          ? <Notice>Still to buy: {batch.missing.map((item) => item.name).join(", ")}.</Notice>
          : <Notice tone="good">Your pantry has everything for it.</Notice>}
        <Warnings {...batch} />
        <Field label={`Day to ${ferment ? "start" : "make"} it`}>
          <select className={inputClass} value={batch.prepDate} disabled={store.disabled}
            onChange={(event) => void store.send("PATCH", url, { day: event.target.value }, "Saving…")}>
            {weekDates(batch.week).map((date) => (
              <option key={date} value={date}>{dayName(date)}, {formatDate(date)}</option>
            ))}
          </select>
        </Field>
        <Inputs inputs={recipe.inputs} store={store} name={recipe.name} />
        {size.field}
        <Tools>
          <button type="button" className="link" disabled={store.disabled || !size.changed}
            onClick={() => size.submit((scale) => void store.send("PATCH", url, { scale }, "Saving…", size.reset))}>
            Change size
          </button>
          <button type="button" className="link" disabled={store.disabled} onClick={() => setRemoving(true)}>Remove batch</button>
        </Tools>
        <p className="quiet">{formatKeeping(recipe)}</p>
      </div>
      <ActionBar>
        {back}
        <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => setMaking(true)}>
          {ferment ? "Started it" : "Made it"}
        </button>
      </ActionBar>
      {making
        ? <MakePanel store={store} batch={batch} onClose={() => setMaking(false)} onSaved={close} />
        : <Status store={store} />}
    </>
  );
}

function MadeBatch({ store, batch, close }: RecordProps & { batch: BatchView }) {
  const spread = useSpread();
  const { recipe, madeOn, readyOn, storage } = batch;
  const kept = storage === "freezer" ? recipe.freezerDays : recipe.fridgeDays;
  return (
    <>
      <PageHead kicker="Prep" title={recipe.name} dish={painting(recipe.kind)} />
      <Dish n={painting(recipe.kind)} size={170} className="mx-auto my-4" />
      <p className="text-stone-600">
        {recipe.kind === "ferment" ? "Started" : "Made"} {madeOn && formatDate(madeOn)}, in the {storage}.
        {readyOn && ` Ready on ${formatDate(readyOn)}.`}
      </p>
      {readyOn && <p className="quiet">{readyOn <= localToday() ? "Ready. " : ""}These dates don’t certify that a batch is safe.</p>}
      <Warnings {...batch} />
      <Inputs inputs={recipe.inputs} store={store} name={recipe.name} />
      {madeOn && kept && (
        <p className="row"><span className="main">Use by</span><span className="qty">{formatDate(addDays(readyOn ?? madeOn, kept))}</span></p>
      )}
      <Link className="row" href={`/?week=${batch.week}`}><span className="main">This week’s meals</span><Icon name="next" /></Link>
      <ActionBar>
        {spread ? <span /> : <button type="button" className="link" disabled={store.disabled} onClick={close}>Prep</button>}
        <button type="button" className="link" aria-label={`Undo making ${recipe.name}`} disabled={store.disabled}
          onClick={() => void store.send("DELETE", store.at(`/api/prep/batches/${batch.id}/make`), undefined, "Putting it back…", close)}>
          Undo
        </button>
      </ActionBar>
      <Status store={store} />
    </>
  );
}

function Template({ store, template, close }: RecordProps & { template: TemplateView }) {
  const spread = useSpread();
  const [editing, setEditing] = useState(false);
  const { needed } = template;
  const size = useSize(needed?.scale || 1);
  const url = `/api/prep/templates/${template.id}`;

  return (
    <>
      {editing ? <Editor store={store} template={template} onClose={() => setEditing(false)} /> : (
        <>
          <PageHead kicker="Prep" title={template.name} dish={painting(template.kind)} />
          <p className="quiet">
            {template.method !== "none" && `${METHOD_LABELS[template.method]} · `}
            {formatTime(template)} · {formatYield({ yieldGrams: template.yieldGrams * size.scale }, store.units)}
          </p>
          <h2 className="section-head">{size.scale === 1 ? "For one batch" : `For ${size.scale} batches`}</h2>
          <div className="flex flex-col gap-3">
            <Inputs inputs={template.inputs} scale={size.scale} store={store} name={template.name} />
            {size.field}
            {needed && (
              <Notice tone="good">
                This week&apos;s meals use about {formatWeight(needed.grams, store.units)}
                {needed.haveGrams > 0 && ` and you have ${formatWeight(needed.haveGrams, store.units)}`}.{" "}
                {needed.scale > 0 ? `${batches(needed.scale)} would cover it.` : "That's enough."}
              </Notice>
            )}
            <Warnings {...template} />
            {template.note && <p>{template.note}</p>}
            <p className="quiet">
              {formatKeeping(template)}
              {template.readyDays > 0 && `. Started today, it would be ready on ${formatDate(addDays(localToday(), template.readyDays))}.`}
            </p>
            <Tools>
              <button type="button" className="link" disabled={store.disabled} onClick={() => setEditing(true)}>Edit</button>
              <button type="button" className="link" disabled={store.disabled}
                onClick={() => void store.send("POST", store.at(`${url}/copy`), undefined, "Copying…", close)}>Copy</button>
              <ConfirmButton label="Delete" confirm="Tap again to delete"
                onConfirm={() => void store.send("DELETE", store.at(url), undefined, "Deleting…", close)} />
            </Tools>
          </div>
          <ActionBar>
            {spread ? <span /> : <button type="button" className="link" disabled={store.disabled} onClick={close}>Back</button>}
            <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => size.submit((scale) => {
              const body = { recipeId: template.id, scale, day: localToday() };
              void store.send("POST", store.at("/api/prep/batches"), body, "Planning the batch…", close);
            })}>Plan this batch</button>
          </ActionBar>
        </>
      )}
      <Status store={store} />
    </>
  );
}

function batchCaption(batch: BatchView) {
  const { recipe, madeOn, readyOn, prepDate, storage } = batch;
  const ferment = recipe.kind === "ferment";
  if (readyOn && readyOn <= localToday()) return `Ready · Started ${madeOn && shortDay(madeOn)} · Ready on ${shortDay(readyOn)}`;
  if (madeOn) return `${ferment ? "Started" : "Made"} ${shortDay(madeOn)} · ${readyOn ? `Ready on ${shortDay(readyOn)}` : `In the ${storage}`}`;
  const day = prepDate === localToday() ? "today" : shortDay(prepDate);
  return ferment ? `Start ${day} · Ready ${shortDay(addDays(prepDate, recipe.readyDays))}` : `${batches(batch.scale)} · Make ${day} · ${formatTime(recipe)}`;
}

type Selection = { type: "batch"; id: number; make?: boolean } | { type: "template"; id: number } | { type: "new" } | { type: "removed"; batch: BatchView };

export function Prep() {
  const store = usePrep();
  const { prep } = store;
  const notebook = useNotebook();
  const spread = !!notebook?.spread;
  const params = useSearchParams();
  const [choice, setChoice] = useState<Selection | null>(() => params.has("batch")
    ? { type: "batch", id: Number(params.get("batch")), make: params.get("make") === "1" } : null);
  const first: Selection | null = !spread || !prep ? null
    : prep.batches.length ? { type: "batch", id: prep.batches[0].id }
    : prep.templates.length ? { type: "template", id: prep.templates[0].id } : { type: "new" };
  const selected = choice ?? first;
  const batch = selected?.type === "batch" && prep?.batches.find((item) => item.id === selected.id);
  const template = selected?.type === "template" && prep?.templates.find((item) => item.id === selected.id);
  const removed = selected?.type === "removed" ? selected.batch : null;
  const original = removed && prep?.templates.find((item) => item.kind === removed.recipe.kind && item.name === removed.recipe.name &&
    item.mainInput === removed.recipe.mainInput && item.inputs.length === removed.recipe.inputs.length &&
    item.inputs.every((input, index) => {
      const old = removed.recipe.inputs[index];
      return old.name === input.name && old.unit === input.unit && old.qty === (input.qty === null ? null : input.qty * removed.scale);
    }));
  const active = Boolean(batch || template || removed || selected?.type === "new");
  const close = () => { store.setFailure(null); setChoice(null); };
  const page = notebook?.[spread ? "right" : "left"].body;
  useLayoutEffect(() => { page?.scrollTo({ top: 0 }); }, [page, choice]);

  if (!prep) return (
    <>
      <PageHead kicker="This week" title="Prep" dish={9} />
      {store.ready ? <LoadFailed what="Prep" disabled={store.disabled} onRetry={() => void store.send("GET", store.url, undefined, "Loading…")} />
        : <p className="quiet">Loading…</p>}
      <Status store={store} />
    </>
  );

  return (
    <>
      {(spread || !active) && (
        <>
          <PageHead kicker="This week" title="Prep" dish={9} />
          <p className="quiet">Cook, roast, pickle and ferment ahead, and your week is planned around it.</p>
          {(["planned", "made"] as const).map((state) => {
            const group = prep.batches.filter((entry) => entry.status === state);
            if (!group.length) return null;
            return (
              <section key={state}>
                <h2 className="section-head">{state === "planned" ? "To make" : "Made"}</h2>
                <ul aria-label={state === "planned" ? "Planned batches" : "Made batches"}>
                  {group.map((entry) => (
                    <li key={entry.id}>
                      <button className="row" type="button" disabled={store.disabled}
                        aria-expanded={!!batch && batch.id === entry.id} onClick={() => setChoice({ type: "batch", id: entry.id })}>
                        <span className="main">
                          {entry.recipe.name}<small>{batchCaption(entry)}</small>
                          {entry.breaks.map((line) => <span key={line} className="block text-sm text-red-700">{line}</span>)}
                        </span>
                        <Icon name="next" size={15} />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
          <h2 className="section-head">Templates</h2>
          {PREP_KINDS.map((kind) => {
            const group = prep.templates.filter((entry) => entry.kind === kind);
            if (!group.length) return null;
            return (
              <ul key={kind} aria-label={PREP_KIND_LABELS[kind]}>
                {group.map((entry) => (
                  <li key={entry.id}>
                    <button type="button" className="row" disabled={store.disabled}
                      aria-expanded={!!template && template.id === entry.id} onClick={() => setChoice({ type: "template", id: entry.id })}>
                      <Dish n={painting(kind)} size={60} />
                      <span className="main">
                        <span className="font-serif text-xl text-[var(--green)]">{entry.name}</span>
                        <small>{PREP_KIND_LABELS[kind]} · {formatTime(entry)}</small>
                        {entry.guess && <span className="block text-sm text-amber-800">Times and yield are guesses</span>}
                        {entry.needed && entry.needed.scale > 0 && <span className="block text-sm text-emerald-800">Used in this week&apos;s meals</span>}
                        {entry.breaks.map((line) => <span key={line} className="block text-sm text-red-700">{line}</span>)}
                        {entry.warning && <span className="block text-sm text-amber-800">{entry.warning}</span>}
                      </span>
                      <Icon name="next" size={15} />
                    </button>
                  </li>
                ))}
              </ul>
            );
          })}
          <ActionBar>
            <Link className="link" href="/shopping">Shopping list</Link>
            <button type="button" className={buttonClass.primary} disabled={store.disabled}
              onClick={() => setChoice({ type: "new" })}>New template</button>
          </ActionBar>
        </>
      )}
      <RecordView open={active} title="Prep" heading={false}>
        {batch && (batch.status === "planned"
          ? <PlannedBatch key={batch.id} store={store} batch={batch} close={close} removed={() => setChoice({ type: "removed", batch })} startMaking={selected?.type === "batch" && !!selected.make} />
          : <MadeBatch key={batch.id} store={store} batch={batch} close={close} />)}
        {removed && <>
          <PageHead kicker="Prep" title="Batch removed" dish={painting(removed.recipe.kind)} />
          <Notice tone="good">{removed.recipe.name} removed.</Notice>
          {original && <>
            <button type="button" className="link" disabled={store.disabled} onClick={() => {
              const body = { recipeId: original.id, day: removed.prepDate, scale: removed.scale };
              void store.send("POST", `/api/prep/batches?week=${removed.week}`, body, "Restoring batch…", close);
            }}>Undo</button>
            <button type="button" className="row" onClick={() => setChoice({ type: "template", id: original.id })}>
              <span className="main">Plan this batch</span><Icon name="next" />
            </button>
          </>}
          {!spread && <ActionBar><button className="link" type="button" onClick={close} disabled={store.disabled}>Prep</button></ActionBar>}
          <Status store={store} />
        </>}
        {template && <Template key={template.id} store={store} template={template} close={close} />}
        {selected?.type === "new" && <><Editor store={store} onClose={close} /><Status store={store} /></>}
      </RecordView>
    </>
  );
}
