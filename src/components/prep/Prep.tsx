"use client";

import { readNumber } from "@/lib/number-input";
import Link from "next/link";
import { useState } from "react";
import { RecordList, RecordView, useRecord } from "@/components/shell/Record";
import { pageToTop } from "@/components/shell/scroll";
import { Status } from "@/components/Status";
import { buttonClass, ConfirmButton, Field, inputClass, LoadFailed, PageHead } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import { addDays, formatAmount, formatDate, formatWeight, localToday } from "@/lib/pantry/amounts";
import {
  METHOD_LABELS,
  PREP_KIND_LABELS,
  PREP_KINDS,
  PREP_LIMITS,
  type BatchView,
  type PrepInput,
  type PrepState,
  type TemplateView,
} from "@/lib/prep/types";
import { dayName, mondayOf, weekDates } from "@/lib/plan/week";
import { Editor } from "./Editor";
import { formatKeeping, formatTime, formatYield } from "./format";
import { MakePanel } from "./MakePanel";

function usePrep() {
  // The week of the phone's own date.
  const [week] = useState(() => mondayOf(localToday()));
  const url = `/api/prep?week=${week}`;
  const { value, ...state } = useServerState<PrepState | null>(null, url);
  return {
    ...state,
    prep: value,
    week,
    url,
    units: value?.units ?? ("us" as const),
    /** Changes say which week's screen to answer with. */
    at: (path: string) => `${path}?week=${week}`,
  };
}

export type PrepStore = ReturnType<typeof usePrep>;

function Inputs({ inputs, scale, units, label }: { inputs: PrepInput[]; scale: number; units: PrepState["units"]; label: string }) {
  return (
    <ul aria-label={label} className="list-disc pl-5 [overflow-wrap:anywhere]">
      {inputs.map((input, index) => (
        <li key={index}>
          {input.name}
          {input.qty !== null && input.unit !== null && (
            <span className="text-stone-600">: {formatAmount(input.qty * scale, input.unit, units)}</span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Warnings({ breaks, warning, safety }: { breaks: string[]; warning: string | null; safety?: string | null }) {
  return (
    <>
      {breaks.map((line) => (
        <span key={line} className="block text-sm font-medium text-red-700">
          {line}
        </span>
      ))}
      {warning && (
        <span className="block rounded-lg border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">{warning}</span>
      )}
      {safety && <span className="block text-sm text-stone-700">{safety}</span>}
    </>
  );
}

/** "1", "1.5": how many batches, or null if the box holds something else. */
function batches(value: string): number | null {
  const read = readNumber(value, { what: "how many batches" });
  return "value" in read && read.value >= PREP_LIMITS.minScale && read.value <= PREP_LIMITS.maxScale ? read.value : null;
}

const SCALE_HELP = `Enter how many batches, from ${PREP_LIMITS.minScale} to ${PREP_LIMITS.maxScale}.`;

function PlannedBatch({ store, batch }: { store: PrepStore; batch: BatchView }) {
  const [making, setMaking] = useState(false);
  const [size, setSize] = useState<string | null>(null);
  const { recipe } = batch;
  const shown = size ?? String(batch.scale);
  const ferment = recipe.kind === "ferment";
  const how = recipe.method === "none" ? null : METHOD_LABELS[recipe.method];

  function resize() {
    const scale = batches(shown);
    if (scale === null) return store.setFailure({ message: SCALE_HELP });
    void store.send("PATCH", store.at(`/api/prep/batches/${batch.id}`), { scale }, "Saving…", () => setSize(null));
  }

  return (
    <li className="flex flex-col gap-3 rounded-lg border border-stone-300 bg-white p-3">
      <div className="[overflow-wrap:anywhere]">
        <h3 className="font-semibold">{recipe.name}</h3>
        <p className="text-sm text-stone-600">
          {batch.scale === 1 ? "1 batch" : `${batch.scale} batches`} · {formatYield(recipe, store.units)} ·{" "}
          {formatTime(recipe)}
          {how && ` · ${how}`} · {formatKeeping(recipe)}
        </p>
        {batch.week !== store.week && (
          <p className="text-sm text-amber-800">On the shopping list for the week of {formatDate(batch.week)}.</p>
        )}
        <p className="mt-1 text-sm">
          {batch.missing.length
            ? `Still to buy: ${batch.missing.map((item) => item.name).join(", ")}.`
            : "Your pantry has everything for it."}
        </p>
        <Warnings breaks={batch.breaks} warning={making ? null : batch.warning} safety={making ? null : batch.safety} />
      </div>
      <Field label={`Day to ${ferment ? "start" : "make"} it`}>
        <select
          className={inputClass}
          value={batch.prepDate}
          disabled={store.disabled}
          onChange={(event) =>
            void store.send("PATCH", store.at(`/api/prep/batches/${batch.id}`), { day: event.target.value }, "Saving…")
          }
        >
          {weekDates(batch.week).map((date) => (
            <option key={date} value={date}>
              {dayName(date)}, {formatDate(date)}
            </option>
          ))}
        </select>
      </Field>
      <Inputs inputs={recipe.inputs} scale={1} units={store.units} label={`Inputs for ${recipe.name}`} />
      {making ? (
        <MakePanel store={store} batch={batch} onClose={() => setMaking(false)} />
      ) : (
        <>
          <div className="flex items-end gap-2">
            <div className="w-28">
              <Field label="Batches">
                <input className={inputClass} inputMode="decimal" value={shown} onChange={(event) => setSize(event.target.value)} />
              </Field>
            </div>
            <button type="button" className={buttonClass.secondary} disabled={store.disabled || size === null} onClick={resize}>
              Change size
            </button>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => setMaking(true)}>
              {ferment ? "Started it" : "Made it"}
            </button>
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={store.disabled}
              onClick={() => void store.send("DELETE", store.at(`/api/prep/batches/${batch.id}`), undefined, "Removing…")}
            >
              Remove batch
            </button>
          </div>
        </>
      )}
    </li>
  );
}

function MadeBatch({ store, batch }: { store: PrepStore; batch: BatchView }) {
  return (
    <li className="flex items-center justify-between gap-3 rounded-lg border border-stone-300 bg-white p-3">
      <span className="min-w-0 [overflow-wrap:anywhere]">
        <span className="block font-semibold">{batch.recipe.name}</span>
        <span className="block text-sm text-stone-600">
          {batch.recipe.kind === "ferment" ? "Started" : "Made"} {batch.madeOn && formatDate(batch.madeOn)}
          {batch.readyOn && batch.readyOn > localToday()
            ? `. Ready on ${formatDate(batch.readyOn)}`
            : `, in the ${batch.storage}`}
        </span>
        <Warnings breaks={batch.breaks} warning={null} />
      </span>
      <button
        type="button"
        className={buttonClass.secondary}
        aria-label={`Undo making ${batch.recipe.name}`}
        disabled={store.disabled}
        onClick={() => void store.send("DELETE", store.at(`/api/prep/batches/${batch.id}/make`), undefined, "Putting it back…")}
      >
        Undo
      </button>
    </li>
  );
}

function Template({
  store,
  template,
  onPlanned,
}: {
  store: PrepStore;
  template: TemplateView;
  onPlanned: () => void;
}) {
  const [open, setOpen] = useRecord(String(template.id));
  const [editing, setEditing] = useState(false);
  const [size, setSize] = useState<string | null>(null);
  const { needed } = template;
  const shown = size ?? String(needed?.scale || 1);
  const scale = batches(shown);

  function plan() {
    if (scale === null) return store.setFailure({ message: SCALE_HELP });
    // Today, which is in the week shown.
    const body = { recipeId: template.id, scale, day: localToday() };
    void store.send("POST", store.at("/api/prep/batches"), body, "Planning the batch…", () => {
      setOpen(false);
      setSize(null);
      onPlanned();
    });
  }

  return (
    <li className="rounded-lg border border-stone-300 bg-white p-3">
      <button
        type="button"
        className="flex min-h-11 w-full flex-col items-start text-left [overflow-wrap:anywhere]"
        aria-expanded={open}
        disabled={store.disabled}
        onClick={() => {
          setOpen(!open);
          setEditing(false);
        }}
      >
        <span className="font-semibold">{template.name}</span>
        <span className="text-sm text-stone-600">
          {formatYield(template, store.units)} · {formatTime(template)}
          {template.method !== "none" && ` · ${METHOD_LABELS[template.method]}`}
        </span>
        <span className="text-sm text-stone-600">{formatKeeping(template)}</span>
        {template.guess && <span className="text-sm text-amber-800">Times and yield are guesses</span>}
        {needed && needed.scale > 0 && <span className="text-sm text-emerald-800">Used in this week&apos;s meals</span>}
        <Warnings breaks={template.breaks} warning={template.warning} safety={template.safety} />
      </button>

      <RecordView open={open} title={template.name}>
      {editing && <Editor store={store} template={template} onClose={() => setEditing(false)} />}
      {!editing && (
        <div className="mt-3 flex flex-col gap-3 border-t border-stone-200 pt-3">
          {template.note && <p className="text-sm [overflow-wrap:anywhere]">{template.note}</p>}
          {template.readyDays > 0 && (
            <p className="text-sm text-stone-600">
              Started today, it would be ready on {formatDate(addDays(localToday(), template.readyDays))}.
            </p>
          )}
          {needed && (
            <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-2 text-sm">
              This week&apos;s meals use about {formatWeight(needed.grams, store.units)}
              {needed.haveGrams > 0 && ` and you have ${formatWeight(needed.haveGrams, store.units)}`}.{" "}
              {needed.scale > 0
                ? `${needed.scale === 1 ? "1 batch" : `${needed.scale} batches`} would cover it.`
                : "That's enough."}
            </p>
          )}
          <Field label="Batches">
            <input className={inputClass} inputMode="decimal" value={shown} onChange={(event) => setSize(event.target.value)} />
          </Field>
          <Inputs inputs={template.inputs} scale={scale ?? 1} units={store.units} label={`Inputs for ${template.name}`} />
          <p className="text-sm text-stone-600">
            {formatYield({ yieldGrams: template.yieldGrams * (scale ?? 1) }, store.units)}.
          </p>
          <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={plan}>
            Plan this batch
          </button>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={() => setEditing(true)}>
              Edit
            </button>
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={store.disabled}
              onClick={() => void store.send("POST", store.at(`/api/prep/templates/${template.id}/copy`), undefined, "Copying…")}
            >
              Copy
            </button>
            <ConfirmButton
              label="Delete"
              confirm="Tap again to delete"
              onConfirm={() => void store.send("DELETE", store.at(`/api/prep/templates/${template.id}`), undefined, "Deleting…")}
            />
          </div>
        </div>
      )}
      </RecordView>
    </li>
  );
}

export function Prep() {
  const store = usePrep();
  const [adding, setAdding] = useState(false);
  const { prep } = store;
  const planned = prep?.batches.filter((batch) => batch.status === "planned") ?? [];
  const made = prep?.batches.filter((batch) => batch.status === "made") ?? [];
  // The list reads by kind, so the first record is the first of the first kind that has any.
  const firstTemplate = PREP_KINDS.flatMap((kind) => prep?.templates.filter((template) => template.kind === kind) ?? [])[0];

  return (
    <div className="flex flex-col gap-6 pb-4">
      <div>
        <PageHead kicker="Your kitchen" title="Prep" dish={4} />
        <p className="text-stone-600">Cook, roast, pickle and ferment ahead, and your week is planned around it.</p>
      </div>

      {!prep ? (
        store.ready ? (
          <LoadFailed
            what="Prep"
            disabled={store.disabled}
            onRetry={() => void store.send("GET", store.url, undefined, "Loading…")}
          />
        ) : (
          <p className="text-stone-600">Loading…</p>
        )
      ) : (
        <>
          {planned.length > 0 && (
            <section className="flex flex-col gap-2" aria-labelledby="planned-heading">
              <h2 id="planned-heading" className="section-head">
                To make
              </h2>
              <p className="text-sm text-stone-600">
                What you lack is on the{" "}
                <Link href="/" className="inline-flex min-h-11 items-center font-medium underline">
                  shopping list
                </Link>
                .
              </p>
              <ul className="flex flex-col gap-2" aria-label="Planned batches">
                {planned.map((batch) => (
                  <PlannedBatch key={batch.id} store={store} batch={batch} />
                ))}
              </ul>
            </section>
          )}
          {made.length > 0 && (
            <section className="flex flex-col gap-2" aria-labelledby="made-heading">
              <h2 id="made-heading" className="section-head">
                Made
              </h2>
              <ul className="flex flex-col gap-2" aria-label="Made batches">
                {made.map((batch) => (
                  <MadeBatch key={batch.id} store={store} batch={batch} />
                ))}
              </ul>
            </section>
          )}

          <section className="flex flex-col gap-3" aria-labelledby="templates-heading">
            <h2 id="templates-heading" className="section-head">
              Templates
            </h2>
            {adding ? (
              <div className="rounded-lg border border-stone-300 bg-white p-3">
                <h3 className="mb-2 font-semibold">New template</h3>
                <Editor store={store} onClose={() => setAdding(false)} />
              </div>
            ) : (
              <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={() => setAdding(true)}>
                New template
              </button>
            )}
            <RecordList
              title="Prep"
              firstId={firstTemplate ? String(firstTemplate.id) : null}
              empty={
                <div className="flex flex-col items-start gap-3">
                  <h2 className="text-[22px]">No templates yet</h2>
                  <p className="text-stone-600">A template says how you cook something ahead: what goes in, what it makes and how long it keeps.</p>
                  <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => setAdding(true)}>
                    New template
                  </button>
                </div>
              }
            >
            {PREP_KINDS.map((kind) => {
              const group = prep.templates.filter((template) => template.kind === kind);
              if (!group.length) return null;
              return (
                <div key={kind} className="flex flex-col gap-2">
                  <h3 className="section-head">{PREP_KIND_LABELS[kind]}</h3>
                  <ul className="flex flex-col gap-2" aria-label={PREP_KIND_LABELS[kind]}>
                    {group.map((template) => (
                      <Template
                        key={template.id}
                        store={store}
                        template={template}
                        // The new batch is at the top of the screen.
                        onPlanned={pageToTop}
                      />
                    ))}
                  </ul>
                </div>
              );
            })}
            </RecordList>
          </section>
        </>
      )}
      <Status store={store} />
    </div>
  );
}
