"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { useNotebook } from "@/components/shell/context";
import { RecordView } from "@/components/shell/Record";
import { Status } from "@/components/Status";
import { buttonClass, ConfirmButton, Field, inputClass, LoadFailed, Toggle, PageHead } from "@/components/ui";
import { useServerState } from "@/components/useServerState";
import { MACRO_KEYS, type MacroKey } from "@/lib/household/types";
import { INTAKE_LIMITS, type DaySummary, type DiaryState, type EntryView, type Totals } from "@/lib/intake/types";
import { UsdaNote } from "@/components/nutrition/UsdaNote";
import { formatNutrient } from "@/lib/nutrition/micros";
import { addDays, formatDate, localToday } from "@/lib/pantry/amounts";
import { SLOT_LABELS } from "@/lib/plan/types";
import { dayName } from "@/lib/plan/week";
import { Scanner } from "./Scanner";
import { Servings } from "./Servings";

const NAMES: Record<MacroKey, string> = { kcal: "Calories", protein: "Protein", carbs: "Carbs", fat: "Fat", fiber: "Fiber" };

const number = (value: number) => value.toLocaleString("en-US", { maximumFractionDigits: 1 });
const unit = (key: MacroKey) => (key === "kcal" ? "kcal" : "g");
/** Unknown is shown as unknown, never as zero. */
const amount = (key: MacroKey, value: number | null) => (value === null ? "unknown" : `${number(value)} ${unit(key)}`);

/** "600 kcal · 25 g protein · …", wrapping only between the figures. */
const line = (totals: Totals) =>
  MACRO_KEYS.map((key, index) => (
    <Fragment key={key}>
      {index > 0 && " · "}
      <span className="whitespace-nowrap">
        {amount(key, totals[key])}
        {key !== "kcal" && ` ${NAMES[key].toLowerCase()}`}
      </span>
    </Fragment>
  ));

/** Whether any of an entry's numbers are USDA's, as opposed to all AI estimates. */
const usesUsda = (entry: EntryView) =>
  entry.totals.kcal !== null && (entry.source !== "quick" || entry.parts.some((part) => !part.estimate));

/** Where an entry's numbers come from, in words, so USDA, a product label and an AI guess are never mixed up. */
function sourceOf(entry: EntryView): string | null {
  if (entry.totals.kcal === null && !entry.isEstimate) return null;
  if (entry.source === "scan") return "Product label";
  if (entry.source === "quick") {
    const estimated = entry.parts.some((part) => part.estimate);
    if (estimated && entry.parts.some((part) => !part.estimate)) return "USDA and AI estimate";
    return estimated || entry.isEstimate ? "AI estimate" : "USDA";
  }
  return entry.isEstimate ? "USDA and AI estimate" : "USDA";
}

const shortDay = (date: string) => `${dayName(date)}, ${formatDate(date).replace(/, \d{4}$/, "")}`;

function useDiary(today: string) {
  const { value, ...state } = useServerState<DiaryState | null>(null, `/api/intake?date=${today}`);
  return { ...state, diary: value };
}
type DiaryStore = ReturnType<typeof useDiary>;

function EstimateBadge() {
  return (
    <span className="rounded border border-amber-400 bg-amber-50 px-1.5 text-sm font-medium text-amber-900">Estimate</span>
  );
}

function DayTotals({ diary }: { diary: DiaryState }) {
  const { day, targets } = diary;
  return (
    <section aria-labelledby="totals-heading" className="rounded-lg border border-stone-300 bg-white p-3">
      <div className="flex items-center">
        <h2 id="totals-heading" className="flex flex-wrap items-center gap-2 text-lg font-semibold">
          Totals {day.isEstimate && <EstimateBadge />}
        </h2>
        {diary.entries.some(usesUsda) && <UsdaNote />}
      </div>
      <dl className="flex flex-col gap-2">
        {MACRO_KEYS.map((key) => {
          const total = day.totals[key];
          const target = targets?.[key];
          return (
            <div key={key} className="flex flex-wrap justify-between gap-x-3">
              <dt>{NAMES[key]}</dt>
              <dd className="text-right" data-testid={`total-${key}`}>
                {target === undefined ? amount(key, total) : `${total === null ? "unknown" : number(total)} of ${number(target)} ${unit(key)}`}
              </dd>
              {!!target && (
                <dd className="basis-full">
                  <progress
                    className="h-2 w-full accent-emerald-700"
                    aria-label={`${NAMES[key]} against target`}
                    value={Math.min(total ?? 0, target)}
                    max={target}
                  />
                </dd>
              )}
            </div>
          );
        })}
      </dl>
      {day.isEstimate && <p className="mt-2 text-sm text-amber-900">Includes AI estimates.</p>}
      {day.partial && <p className="mt-2 text-sm text-amber-900">Some food isn&apos;t counted, so these are too low.</p>}
      {diary.micros.length > 0 && (
        <details className="mt-2">
          <summary className="flex min-h-11 cursor-pointer items-center font-medium">Micronutrients</summary>
          <dl className="flex flex-col gap-1 text-sm" aria-label="Micronutrients">
            {diary.micros.map((micro) => (
              <div key={micro.label} className="flex justify-between gap-3">
                <dt>{micro.label}</dt>
                <dd className="text-right">
                  {micro.partial && "at least "}
                  {formatNutrient(micro.amount, micro.unit)}
                </dd>
              </div>
            ))}
          </dl>
          {diary.micros.some((micro) => micro.partial) && (
            <p className="mt-2 text-sm text-stone-600">“At least” means some of what was eaten has no USDA value for it.</p>
          )}
        </details>
      )}
    </section>
  );
}

function Entry({ store, entry }: { store: DiaryStore; entry: EntryView }) {
  const url = `/api/intake/${entry.id}`;
  const kind =
    entry.source === "quick"
      ? "Quick log"
      : entry.source === "scan"
        ? "Scanned"
        : entry.extra
        ? "Extra"
        : entry.slot
          ? `Planned ${SLOT_LABELS[entry.slot].toLowerCase()}`
          : "Planned meal";
  return (
    <li aria-label={entry.title} className="flex min-w-0 flex-col gap-2 rounded-lg border border-stone-300 bg-white p-3 [overflow-wrap:anywhere]">
      <div>
        <p className="flex flex-wrap items-center gap-2">
          <span className="font-semibold first-letter:uppercase">{entry.title}</span>
          {entry.isEstimate && <EstimateBadge />}
          {usesUsda(entry) && <UsdaNote kind={entry.source === "scan" ? "label" : "counted"} />}
        </p>
        <p className="text-sm text-stone-600">
          {kind}
          {sourceOf(entry) && ` · ${sourceOf(entry)}`}
        </p>
        <p data-testid="entry-totals">{line(entry.totals)}</p>
      </div>
      {entry.parts.length > 0 && (
        <ul aria-label="Breakdown" className="text-sm text-stone-600">
          {entry.parts.map((part, index) => (
            <li key={index}>
              {part.name}: {part.foods.map((food) => `${food.name} ${number(food.grams)} g`).join(", ") || "no breakdown"}
              {part.estimate && <span className="font-medium text-amber-900"> (estimate)</span>}
            </li>
          ))}
        </ul>
      )}
      {entry.note && <p className="text-sm text-amber-900">{entry.note}</p>}
      {entry.uncounted.length > 0 && <p className="text-sm text-amber-900">Not counted: {entry.uncounted.join(", ")}.</p>}
      {entry.incomplete.length > 0 && (
        <p className="text-sm text-amber-900">Too low for {entry.incomplete.join(", ")}: some foods lack a value.</p>
      )}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span>Servings</span>
          <Servings
            value={entry.servings}
            whose={entry.title}
            allowNone={false}
            disabled={store.disabled}
            onChange={(servings) => void store.send("PATCH", url, { servings })}
          />
        </div>
        <ConfirmButton label="Remove" confirm="Tap to remove" onConfirm={() => void store.send("DELETE", url, undefined, "Removing…")} />
      </div>
    </li>
  );
}

function QuickLog({ store, person, date }: { store: DiaryStore; person: number; date: string }) {
  const [text, setText] = useState("");
  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim()) return;
        void store.send("POST", "/api/intake", { person, date, text }, "Working out what you ate…", () => setText(""));
      }}
    >
      <Field label="Quick log" hint="Something else you ate, such as “2 eggs and toast”.">
        <input
          className={inputClass}
          value={text}
          maxLength={INTAKE_LIMITS.text}
          disabled={store.disabled}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      <button type="submit" className={buttonClass.primary} disabled={store.disabled || !text.trim()}>
        Add
      </button>
    </form>
  );
}

function WeekSummary({ diary, week, onPick, disabled }: { diary: DiaryState; week: DaySummary[]; onPick: (date: string) => void; disabled: boolean }) {
  const row = (day: DaySummary) => (
    <li key={day.date}>
      <button
        type="button"
        className="flex min-h-12 w-full flex-col items-start rounded-lg border border-stone-300 bg-white px-3 py-2 text-left"
        aria-current={day.date === diary.date ? "date" : undefined}
        disabled={disabled}
        onClick={() => onPick(day.date)}
      >
        <span className="font-medium">{shortDay(day.date)}</span>
        <span className="text-sm text-stone-600">{day.entries ? line(day.totals) : "Nothing logged"}</span>
        {day.isEstimate && <span className="text-sm text-amber-900">Includes estimates</span>}
        {day.partial && <span className="text-sm text-amber-900">Not everything counted</span>}
      </button>
    </li>
  );
  return (
    <section aria-labelledby="week-heading" className="flex flex-col gap-2">
      <div className="flex items-center">
        <h2 id="week-heading" className="section-head">
          Last 7 days
        </h2>
        {week.some((day) => day.entries > 0 && day.totals.kcal !== null) && <UsdaNote />}
      </div>
      {diary.average && (
        <p data-testid="average">
          <span className="font-medium">Average per logged day: </span>
          {line(diary.average)}
        </p>
      )}
      <ul aria-label="Last 7 days" className="flex flex-col gap-2">
        {week.map(row)}
      </ul>
    </section>
  );
}

/**
 * The days listed stay put while one of them is opened: picking a day inside the list changes which
 * day is open, not which days are listed, so the list doesn't move under a finger. Going past
 * either end of it, or to someone else, lists the days that end on the new one.
 */
function useListedDays(diary: DiaryState | null): DaySummary[] {
  const [kept, setKept] = useState<{ person: number | null; days: DaySummary[] } | null>(null);
  if (!diary) return kept?.days ?? [];
  const inList = kept && kept.person === diary.person && kept.days.some((day) => day.date === diary.date);
  const next = inList ? kept.days.map((day) => diary.week.find((fresh) => fresh.date === day.date) ?? day) : diary.week;
  const days = kept && JSON.stringify(kept.days) === JSON.stringify(next) ? kept.days : next;
  if (days !== kept?.days || kept?.person !== diary.person) setKept({ person: diary.person, days });
  return days;
}

/** The phone's own date to start with, and the primary person. */
export function Diary() {
  const [today] = useState(() => localToday());
  const store = useDiary(today);
  const { diary } = store;
  const listed = useListedDays(diary);
  const spread = Boolean(useNotebook()?.spread);

  const show = (date: string, person: number | null) =>
    void store.send("GET", `/api/intake?date=${date}${person === null ? "" : `&person=${person}`}`, undefined, "Loading…");

  return (
    <div className="flex flex-col gap-4 pb-4">
      <PageHead kicker="What you ate" title="Notes" dish={8} />
      {!diary ? (
        store.ready ? (
          <LoadFailed what="Your notes" disabled={store.disabled} onRetry={() => show(today, null)} />
        ) : (
          <p className="text-stone-600">Loading your notes…</p>
        )
      ) : diary.person === null ? (
        <>
          <p className="text-stone-600">Add the people you cook for to keep notes.</p>
          {/* With two pages the way forward is on the right, as an open record would be. */}
          <RecordView open title="Notes" heading={false}>
            <div className="flex flex-col items-start gap-3">
              {spread && <h2 className="text-[22px]">Set up your household</h2>}
              <Link href="/onboarding" className={`${buttonClass.primary} inline-flex items-center`}>
                Set up your household
              </Link>
            </div>
          </RecordView>
        </>
      ) : (
        <>
          <div className="flex flex-wrap gap-2" role="group" aria-label="Whose notes">
            {diary.people.map((person) => (
              <Toggle key={person.id} pressed={person.id === diary.person} disabled={store.disabled} onClick={() => show(diary.date, person.id)}>
                {person.name}
              </Toggle>
            ))}
          </div>
          {/* The day is the record: with two pages the days are the list on the left and the day opens on the right. */}
          <RecordView open title="Notes" heading={false}>
            <div className="flex flex-col gap-4">
              <div className="flex items-center justify-between gap-2">
                <button type="button" aria-label="Previous day" className={buttonClass.secondary} disabled={store.disabled} onClick={() => show(addDays(diary.date, -1), diary.person)}>
                  ‹
                </button>
                <p className="text-center text-lg font-semibold" data-testid="diary-date">
                  {diary.date === today ? "Today" : shortDay(diary.date)}
                </p>
                <button type="button" aria-label="Next day" className={buttonClass.secondary} disabled={store.disabled} onClick={() => show(addDays(diary.date, 1), diary.person)}>
                  ›
                </button>
              </div>

              <DayTotals diary={diary} />

              {diary.needsLookup && (
                <button
                  type="button"
                  className={`${buttonClass.secondary} self-start`}
                  disabled={store.disabled}
                  onClick={() => void store.send("POST", "/api/intake/nutrition", { date: diary.date, person: diary.person }, "Looking up foods…")}
                >
                  Look up nutrition
                </button>
              )}

              <section aria-labelledby="eaten-heading" className="flex flex-col gap-2">
                <h2 id="eaten-heading" className="section-head">
                  Eaten
                </h2>
                {diary.entries.length ? (
                  <ul aria-label="Eaten" className="flex flex-col gap-2">
                    {diary.entries.map((entry) => (
                      <Entry key={entry.id} store={store} entry={entry} />
                    ))}
                  </ul>
                ) : (
                  <p className="text-stone-600">Nothing logged. Mark a meal cooked or eaten, or use the quick log.</p>
                )}
              </section>

              <QuickLog store={store} person={diary.person} date={diary.date} />
              {/* A new day or person starts it over, so nothing lands in the wrong diary. */}
              <Scanner key={`${diary.person}-${diary.date}`} store={store} person={diary.person} date={diary.date} />
              {(diary.aiMock || diary.nutritionMock) && (
                <p className="text-sm text-amber-800">
                  {diary.aiMock && "No AI key is set, so the quick log is a placeholder. "}
                  {diary.nutritionMock && "No FoodData Central key is set, so nutrition values are examples."}
                </p>
              )}
            </div>
          </RecordView>

          <WeekSummary diary={diary} week={listed} disabled={store.disabled} onPick={(date) => show(date, diary.person)} />
        </>
      )}
      <Status store={store} />
    </div>
  );
}
