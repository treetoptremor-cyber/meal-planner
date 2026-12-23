"use client";

import Link from "next/link";
import { Fragment, useState } from "react";
import { useNotebook } from "@/components/shell/context";
import { Dish } from "@/components/Painting";
import { paintingsFor } from "@/lib/art";
import { ActionBar } from "@/components/shell/ActionBar";
import { RecordRow } from "@/components/shell/RecordRow";
import { Icon } from "@/components/shell/Icons";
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
    <section aria-label="Daily totals">
      <div className="flex items-center">
        {day.isEstimate && <EstimateBadge />}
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
                {target === undefined
                  ? amount(key, total)
                  : `${total === null ? "unknown" : number(total)} of ${number(target)} ${unit(key)}`}
              </dd>
              {!!target && (
                <dd className="basis-full">
                  <progress
                    className="target-bar"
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
      {day.isEstimate && <p className="notice mt-2">Includes AI estimates.</p>}
      {day.partial && <p className="mt-2 text-sm text-amber-900">Some food isn&apos;t counted, so these are too low.</p>}
    </section>
  );
}

function Micros({ diary }: { diary: DiaryState }) {
  return (
    <>
      {!diary.micros.length && <p>No micronutrients counted for this day.</p>}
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
    </>
  );
}

function entryKind(entry: EntryView) {
  if (entry.source === "quick") return "Quick log";
  if (entry.source === "scan") return "Scanned";
  if (entry.extra) return "Extra";
  return entry.slot ? `Planned ${SLOT_LABELS[entry.slot].toLowerCase()}` : "Planned meal";
}

function Entry({ store, entry }: { store: DiaryStore; entry: EntryView }) {
  const url = `/api/intake/${entry.id}`;
  const kind = entryKind(entry);
  return (
    <section aria-label={entry.title} className="flex min-w-0 flex-col gap-3 [overflow-wrap:anywhere]">
      <div>
        <div className="flex flex-wrap items-center gap-2">
          {entry.isEstimate && <EstimateBadge />}
          {usesUsda(entry) && <UsdaNote kind={entry.source === "scan" ? "label" : "counted"} />}
        </div>
        <p className="text-sm text-stone-600">
          {kind}
          {sourceOf(entry) && ` · ${sourceOf(entry)}`}
        </p>
        <p data-testid="entry-totals">{line(entry.totals)}</p>
      </div>
      {entry.parts.length > 0 && (
        <>
          <h2 className="section-head">Breakdown</h2>
          <ul aria-label="Breakdown" className="text-sm text-stone-600">
            {entry.parts.map((part, index) => (
              <li key={index} className="border-b rule py-3">
                {part.name}: {part.foods.map((food) => `${food.name} ${number(food.grams)} g`).join(", ") || "no breakdown"}
                {part.estimate && <span className="font-medium text-amber-900"> (estimate)</span>}
              </li>
            ))}
          </ul>
        </>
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
        <ConfirmButton
          label="Remove"
          confirm="Tap to remove"
          onConfirm={() => void store.send("DELETE", url, undefined, "Removing…")}
        />
      </div>
    </section>
  );
}

function QuickLog({ store, person, date, close }: { store: DiaryStore; person: number; date: string; close: () => void }) {
  const [text, setText] = useState("");
  return (
    <form
      id="quick-log"
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        if (!text.trim()) return;
        void store.send("POST", "/api/intake", { person, date, text }, "Working out what you ate…", close);
      }}
    >
      <Field label="Quick log" hint="Something else you ate, such as “2 eggs and toast”.">
        <textarea
          rows={3}
          className={inputClass}
          value={text}
          maxLength={INTAKE_LIMITS.text}
          disabled={store.disabled}
          onChange={(event) => setText(event.target.value)}
        />
      </Field>
      <ActionBar>
        <button type="button" className="link" disabled={store.disabled} onClick={close}>
          Cancel
        </button>
        <button type="submit" form="quick-log" className={buttonClass.primary} disabled={store.disabled || !text.trim()}>
          Add
        </button>
      </ActionBar>
    </form>
  );
}

function WeekSummary({
  diary,
  week,
  onPick,
  disabled,
}: {
  diary: DiaryState;
  week: DaySummary[];
  onPick: (date: string) => void;
  disabled: boolean;
}) {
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
    <section aria-label="Weekly summary" className="flex flex-col gap-2">
      {week.some((day) => day.entries > 0 && day.totals.kcal !== null && !day.isEstimate) && <UsdaNote />}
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

type Detail = "quick" | "scan" | "totals" | "micro" | "week" | number;

export function Diary() {
  const [today] = useState(() => localToday());
  const store = useDiary(today);
  const { diary } = store;
  const listed = useListedDays(diary);
  const notebook = useNotebook();
  const spread = notebook?.spread;
  const [selected, setSelected] = useState<Detail>();
  const show = (date: string, person: number | null) =>
    void store.send(
      "GET",
      `/api/intake?date=${date}${person === null ? "" : `&person=${person}`}`,
      undefined,
      "Loading…",
      () => setSelected(undefined),
    );
  const head = (
    <PageHead
      kicker={new Date(`${diary?.date ?? today}T12:00:00`).toLocaleString("en-US", { month: "long" })}
      title="Notes"
      dish={9}
    />
  );
  if (!diary || diary.person === null) {
    return (
      <div className="record-view">
        {head}
        {!diary ? (
          store.ready ? (
            <LoadFailed what="Your notes" disabled={store.disabled} onRetry={() => show(today, null)} />
          ) : (
            <p>Loading your notes…</p>
          )
        ) : (
          <>
            <p>Add the people you cook for to keep notes.</p>
            <RecordView open title="Notes" heading={false}>
              <Link href="/onboarding" className={buttonClass.primary}>
                Set up your household
              </Link>
            </RecordView>
          </>
        )}
        <Status store={store} />
      </div>
    );
  }
  const { person, date, entries, day } = diary;
  const paintings = paintingsFor(entries.map((item) => item.painting));
  const current = typeof selected === "number" && !entries.some((entry) => entry.id === selected) ? undefined : selected;
  const view = current ?? (spread ? (entries[0]?.id ?? "quick") : undefined);
  const entry = entries.find((item) => item.id === view);
  const kicker = `${diary.people.find((member) => member.id === person)?.name} · ${formatDate(date).replace(/, \d{4}$/, "")}`;
  function open(next?: Detail) {
    setSelected(next);
    store.setFailure(null);
    notebook?.[spread ? "right" : "left"].body?.scrollTo({ top: 0 });
  }
  const close = () => open(spread && !entries.length ? "totals" : undefined);
  const summaries = (inTotals = false) => (
    <div className="record-index">
      {!inTotals && (
        <RecordRow
          title="Totals"
          detail={`${amount("kcal", day.totals.kcal)}${day.isEstimate ? " · Includes AI estimates." : ""}`}
          onOpen={() => open("totals")}
        />
      )}
      <RecordRow title="Last 7 days" onOpen={() => open("week")} selected={view === "week"} />
      <RecordRow title="Micronutrients" onOpen={() => open("micro")} selected={view === "micro"} />
    </div>
  );
  const lookup = diary.needsLookup && (
    <button
      type="button"
      className="link"
      disabled={store.disabled}
      onClick={() => void store.send("POST", "/api/intake/nutrition", { date, person }, "Looking up foods…")}
    >
      Look up nutrition
    </button>
  );
  return (
    <>
      {(spread || view === undefined) && (
        <div className="record-view">
          {head}
          <fieldset disabled={store.disabled} className="min-w-0">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Whose notes">
              {diary.people.map((member) => (
                <Toggle key={member.id} pressed={member.id === person} onClick={() => show(date, member.id)}>
                  {member.name}
                </Toggle>
              ))}
            </div>
            <div className="flex items-center justify-between gap-2 border-y rule mt-3 py-0.5">
              <button
                type="button"
                aria-label="Previous day"
                className="grid size-11 place-items-center"
                onClick={() => show(addDays(date, -1), person)}
              >
                <Icon name="prev" size={16} />
              </button>
              <h2
                className="text-center text-[20px]"
                data-testid="diary-date"
                aria-current={date === today ? "date" : undefined}
              >
                {shortDay(date)}
              </h2>
              <button
                type="button"
                aria-label="Next day"
                className="grid size-11 place-items-center"
                onClick={() => show(addDays(date, 1), person)}
              >
                <Icon name="next" size={16} />
              </button>
            </div>
            <h2 className="section-head">Eaten</h2>
            {entries.length ? (
              <ul aria-label="Eaten">
                {entries.map((item, index) => (
                  <li key={item.id} aria-label={item.title} className="record-index">
                    <RecordRow
                      title={item.title}
                      selected={view === item.id}
                      onOpen={() => open(item.id)}
                      painting={<Dish n={paintings[index]} size={62} />}
                      detail={
                        <>
                          {entryKind(item)}
                          {item.isEstimate && " · Estimate"} ·{" "}
                          <span data-testid="entry-totals">{amount("kcal", item.totals.kcal)}</span>
                        </>
                      }
                    />
                  </li>
                ))}
              </ul>
            ) : (
              <p>Nothing logged. Mark a meal cooked or eaten, or use the quick log.</p>
            )}
            {summaries()}
            {lookup}
          </fieldset>
          <ActionBar>
            <button type="button" className="link" disabled={store.disabled} onClick={() => open("scan")}>
              Scan a barcode
            </button>
            <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => open("quick")}>
              Quick log
            </button>
          </ActionBar>
        </div>
      )}
      <RecordView open={view !== undefined} title="Notes" heading={false}>
        <div key={`${person}-${date}-${view}`} className="record-view">
          {view === "scan" ? (
            <Scanner
              store={store}
              person={person}
              date={date}
              kicker={kicker}
              onClose={close}
              onQuick={() => open("quick")}
            />
          ) : (
            <>
              <PageHead
                kicker={kicker}
                title={
                  entry?.title ??
                  (view === "week"
                    ? "Last 7 days"
                    : view === "micro"
                      ? "Micronutrients"
                      : view === "totals"
                        ? "Totals"
                        : "Quick log")
                }
                dish={entry?.slot === "lunch" ? 3 : 4}
              />
              {entry && (
                <>
                  <Entry entry={entry} store={store} />
                  {lookup}
                </>
              )}
              {view === "quick" && (
                <>
                  <QuickLog store={store} person={person} date={date} close={close} />
                  <RecordRow title="Scan a barcode" onOpen={() => open("scan")} />
                  {diary.aiMock && <p className="field-help">No AI key is set, so the quick log is a placeholder.</p>}
                </>
              )}
              {view === "totals" && (
                <>
                  <DayTotals diary={diary} />
                  {!spread && summaries(true)}
                </>
              )}
              {view === "micro" && <Micros diary={diary} />}
              {view === "week" && (
                <WeekSummary diary={diary} week={listed} disabled={store.disabled} onPick={(day) => show(day, person)} />
              )}
              {diary.nutritionMock && (
                <p className="field-help mt-3">No FoodData Central key is set, so nutrition values are examples.</p>
              )}
              {/* With two pages the notes are beside, so nothing leads back to them. */}
              {!spread && view !== "quick" && (
                <ActionBar>
                  <button type="button" className="link" disabled={store.disabled} onClick={close}>
                    Notes
                  </button>
                </ActionBar>
              )}
            </>
          )}
        </div>
        {view !== "scan" && <Status store={store} />}
      </RecordView>
      {view === undefined && <Status store={store} />}
    </>
  );
}
