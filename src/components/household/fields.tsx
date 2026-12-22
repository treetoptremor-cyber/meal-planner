"use client";

import { readNumber } from "@/lib/number-input";
import { Field, inputClass, Toggle } from "@/components/ui";
import {
  CUISINE_OPTIONS,
  EQUIPMENT_OPTIONS,
  MACRO_KEYS,
  MACRO_LIMITS,
  MACRO_LABELS,
  type MacroKey,
  type MacroTargets,
  type Person,
  type Settings,
  type Units,
} from "@/lib/household/types";

// Editable drafts of the saved values, so inputs can hold half-typed text.

const splitList = (text: string) =>
  text
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const toggled = (items: string[], item: string) =>
  items.includes(item) ? items.filter((existing) => existing !== item) : [...items, item];

export interface TasteDraft {
  diet: string;
  dislikes: string;
  cuisines: string[];
  otherCuisines: string;
  targets: Record<MacroKey, string>;
}

export function tasteDraft({ preferences, macroTargets }: Person): TasteDraft {
  return {
    diet: preferences.diet,
    dislikes: preferences.dislikes.join(", "),
    cuisines: preferences.cuisines.filter((cuisine) => CUISINE_OPTIONS.includes(cuisine)),
    otherCuisines: preferences.cuisines.filter((cuisine) => !CUISINE_OPTIONS.includes(cuisine)).join(", "),
    targets: Object.fromEntries(MACRO_KEYS.map((key) => [key, macroTargets?.[key]?.toString() ?? ""])) as Record<
      MacroKey,
      string
    >,
  };
}

export type TargetProblems = Partial<Record<MacroKey, string>>;

/** The request body for a draft, or what to fix, for every field that needs it. */
export function tastePatch(draft: TasteDraft) {
  const targets: MacroTargets = {};
  const problems: TargetProblems = {};
  for (const key of MACRO_KEYS) {
    const text = draft.targets[key].trim();
    if (!text) continue;
    const read = readNumber(text, { what: MACRO_LABELS[key], allowZero: true, max: MACRO_LIMITS[key] });
    if ("error" in read) problems[key] = read.error;
    else targets[key] = read.value;
  }
  if (Object.keys(problems).length) return { problems };
  return {
    body: {
      preferences: {
        diet: draft.diet,
        dislikes: splitList(draft.dislikes),
        cuisines: [...draft.cuisines, ...splitList(draft.otherCuisines)],
      },
      macroTargets: Object.keys(targets).length ? targets : null,
    },
  };
}

export function TasteFields({
  draft,
  onChange,
  problems,
}: {
  draft: TasteDraft;
  problems?: TargetProblems;
  /** `edited` names the target typed in, whose message no longer applies. */
  onChange: (draft: TasteDraft, edited?: MacroKey) => void;
}) {
  const set = (patch: Partial<TasteDraft>) => onChange({ ...draft, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <Field label="Eating style" hint="A preference, not a hard rule.">
        <input
          className={inputClass}
          value={draft.diet}
          maxLength={60}
          placeholder="e.g. mostly vegetarian"
          onChange={(event) => set({ diet: event.target.value })}
        />
      </Field>
      <Field label="Dislikes" hint="Separate with commas.">
        <input
          className={inputClass}
          value={draft.dislikes}
          placeholder="e.g. olives, beets"
          onChange={(event) => set({ dislikes: event.target.value })}
        />
      </Field>
      <fieldset className="min-w-0">
        <legend className="section-head !mt-0 mb-2">Favorite cuisines</legend>
        <div className="flex flex-wrap gap-2">
          {CUISINE_OPTIONS.map((cuisine) => (
            <Toggle
              key={cuisine}
              pressed={draft.cuisines.includes(cuisine)}
              onClick={() => set({ cuisines: toggled(draft.cuisines, cuisine) })}
            >
              {cuisine}
            </Toggle>
          ))}
        </div>
      </fieldset>
      <Field label="Other cuisines" hint="Separate with commas.">
        <input
          className={inputClass}
          value={draft.otherCuisines}
          onChange={(event) => set({ otherCuisines: event.target.value })}
        />
      </Field>
      <fieldset className="min-w-0">
        <legend className="section-head !mt-0 mb-2">Daily targets (optional)</legend>
        <div className="flex flex-wrap gap-2">
          {MACRO_KEYS.map((key) => (
            <Field key={key} label={MACRO_LABELS[key]} error={problems?.[key]}>
              <input
                className={inputClass}
                inputMode="decimal"
                value={draft.targets[key]}
                onChange={(event) => onChange({ ...draft, targets: { ...draft.targets, [key]: event.target.value } }, key)}
              />
            </Field>
          ))}
        </div>
      </fieldset>
    </div>
  );
}

export interface KitchenDraft {
  units: Units;
  weekday: string;
  weekend: string;
  equipment: string[];
  otherEquipment: string;
  leftoversDefault: boolean;
}

export function kitchenDraft(settings: Settings): KitchenDraft {
  return {
    units: settings.units,
    weekday: String(settings.maxCookMinutesWeekday),
    weekend: String(settings.maxCookMinutesWeekend),
    equipment: settings.equipment.filter((item) => EQUIPMENT_OPTIONS.includes(item)),
    otherEquipment: settings.equipment.filter((item) => !EQUIPMENT_OPTIONS.includes(item)).join(", "),
    leftoversDefault: settings.leftoversDefault,
  };
}

export const kitchenBody = (draft: KitchenDraft) => ({
  units: draft.units,
  // An empty box becomes 0, which the server rejects with a clear message.
  maxCookMinutesWeekday: Number(draft.weekday.replace(",", ".")) || 0,
  maxCookMinutesWeekend: Number(draft.weekend.replace(",", ".")) || 0,
  equipment: [...draft.equipment, ...splitList(draft.otherEquipment)],
  leftoversDefault: draft.leftoversDefault,
});

export type KitchenProblems = Partial<Record<"weekday" | "weekend", string>>;

export function kitchenProblem(draft: KitchenDraft): KitchenProblems | undefined {
  const problems: KitchenProblems = {};
  for (const field of ["weekday", "weekend"] as const) {
    const read = readNumber(draft[field], { what: "cooking time in minutes", min: 5, max: 480, whole: true });
    if ("error" in read) problems[field] = read.error;
  }
  return Object.keys(problems).length ? problems : undefined;
}

export function KitchenFields({
  draft,
  onChange,
  problems,
}: {
  draft: KitchenDraft;
  problems?: KitchenProblems;
  onChange: (draft: KitchenDraft, edited?: keyof KitchenProblems) => void;
}) {
  const set = (patch: Partial<KitchenDraft>) => onChange({ ...draft, ...patch });
  return (
    <div className="flex flex-col gap-4">
      <fieldset className="min-w-0">
        <legend className="section-head !mt-0 mb-2">Units</legend>
        <div className="flex flex-wrap gap-2">
          <Toggle pressed={draft.units === "us"} onClick={() => set({ units: "us" })}>
            US (cups, lb)
          </Toggle>
          <Toggle pressed={draft.units === "metric"} onClick={() => set({ units: "metric" })}>
            Metric (g, ml)
          </Toggle>
        </div>
      </fieldset>
      <div className="flex flex-col gap-3">
        <Field label="Weekday cooking limit (minutes)" error={problems?.weekday}>
          <input
            className={inputClass}
            inputMode="numeric"
            value={draft.weekday}
            onChange={(event) => onChange({ ...draft, weekday: event.target.value }, "weekday")}
          />
        </Field>
        <Field label="Weekend cooking limit (minutes)" error={problems?.weekend}>
          <input
            className={inputClass}
            inputMode="numeric"
            value={draft.weekend}
            onChange={(event) => onChange({ ...draft, weekend: event.target.value }, "weekend")}
          />
        </Field>
      </div>
      <fieldset className="min-w-0">
        <legend className="section-head !mt-0 mb-2">Kitchen equipment</legend>
        <div className="flex flex-wrap gap-2">
          {EQUIPMENT_OPTIONS.map((item) => (
            <Toggle
              key={item}
              pressed={draft.equipment.includes(item)}
              onClick={() => set({ equipment: toggled(draft.equipment, item) })}
            >
              {item}
            </Toggle>
          ))}
        </div>
      </fieldset>
      <Field label="Other equipment" hint="Separate with commas.">
        <input
          className={inputClass}
          value={draft.otherEquipment}
          onChange={(event) => set({ otherEquipment: event.target.value })}
        />
      </Field>
      <fieldset className="min-w-0">
        <legend className="section-head !mt-0 mb-2">Lunches</legend>
        <div className="grid grid-cols-1 gap-2">
          <Toggle pressed={draft.leftoversDefault} onClick={() => set({ leftoversDefault: true })}>
            Leftovers from the previous dinner
          </Toggle>
          <Toggle pressed={!draft.leftoversDefault} onClick={() => set({ leftoversDefault: false })}>
            A separate idea each day
          </Toggle>
        </div>
      </fieldset>
    </div>
  );
}
