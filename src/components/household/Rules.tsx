"use client";

import { useState } from "react";
import { buttonClass, ConfirmButton, Field, inputClass, Toggle } from "@/components/ui";
import {
  ALLERGEN_PICKS,
  DIET_PICKS,
  isBuiltInRule,
  lockedTerm,
  RULE_KIND_LABELS,
  type HardRule,
  type Person,
  type QuickPick,
  type RuleKind,
} from "@/lib/household/types";
import type { HouseholdStore } from "./useHousehold";

export interface RuleDraft {
  text: string;
  kind: RuleKind;
}

export const EMPTY_RULE_DRAFT: RuleDraft = { text: "", kind: "avoid" };

const rulesUrl = (person: Person) => `/api/people/${person.id}/rules`;

/** Quick picks and a free-text box for adding hard rules to one person. */
export function AddRules({
  store,
  person,
  draft,
  onDraft,
  onAdded,
}: {
  store: HouseholdStore;
  person: Person;
  draft: RuleDraft;
  onDraft: (draft: RuleDraft) => void;
  onAdded?: () => void;
}) {
  const have = new Set(person.hardRules.map((rule) => rule.key));

  const add = (text: string, kind: RuleKind, then?: () => void) =>
    store.send("POST", rulesUrl(person), { text, kind }, "Saving…", () => {
      then?.();
      onAdded?.();
    });

  const picks = (title: string, options: QuickPick[]) => (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 font-medium">{title}</legend>
      <div className="grid grid-cols-2 gap-2">
        {options.map((pick) => (
          <Toggle
            key={pick.key}
            pressed={have.has(pick.key)}
            // Removing a rule takes the explicit Remove button, not a stray tap.
            disabled={have.has(pick.key)}
            onClick={() => void add(pick.key, pick.kind)}
          >
            {pick.label}
          </Toggle>
        ))}
      </div>
    </fieldset>
  );

  return (
    <div className="flex flex-col gap-4">
      {picks("Allergies", ALLERGEN_PICKS)}
      {picks("Strict diets", DIET_PICKS)}
      <form
        className="flex flex-col gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          if (draft.text.trim()) void add(draft.text, draft.kind, () => onDraft({ ...draft, text: "" }));
        }}
      >
        <Field label="Something else">
          <input
            className={inputClass}
            value={draft.text}
            placeholder="e.g. cilantro, kiwi"
            maxLength={200}
            onChange={(event) => onDraft({ ...draft, text: event.target.value })}
          />
        </Field>
        <div className="flex gap-2">
          <select
            aria-label="Kind of rule"
            className={inputClass}
            value={draft.kind}
            onChange={(event) => onDraft({ ...draft, kind: event.target.value as RuleKind })}
          >
            <option value="avoid">{RULE_KIND_LABELS.avoid}</option>
            <option value="allergy">{RULE_KIND_LABELS.allergy}</option>
            <option value="diet">{RULE_KIND_LABELS.diet}</option>
          </select>
          <button type="submit" className={`${buttonClass.secondary} shrink-0`}>
            Add rule
          </button>
        </div>
      </form>
    </div>
  );
}

function TermList({ store, person, rule }: { store: HouseholdStore; person: Person; rule: HardRule }) {
  const [text, setText] = useState("");
  const fromAi = new Set(rule.aiTerms);
  const locked = lockedTerm(rule);
  // AI suggestions come first, since they are the ones to check.
  const terms = [...rule.terms].sort((a, b) => Number(fromAi.has(b)) - Number(fromAi.has(a)) || a.localeCompare(b));
  const change = (body: { add?: string[]; remove?: string[]; restore?: boolean }, then?: () => void) =>
    store.send("PATCH", rulesUrl(person), { key: rule.key, ...body }, "Saving…", then);

  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          const add = text.split(",").map((term) => term.trim()).filter(Boolean);
          if (add.length) void change({ add }, () => setText(""));
        }}
      >
        <input
          aria-label={`Add a food to ${rule.label}`}
          className={inputClass}
          value={text}
          placeholder="Add a food"
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className={`${buttonClass.secondary} shrink-0`}>
          Add food
        </button>
      </form>
      <p className="text-sm text-stone-600">Tap a food to take it off the list.</p>
      <ul aria-label={`Foods blocked by ${rule.label}`} className="flex max-h-72 flex-wrap gap-2 overflow-y-auto">
        {terms.map((term) => (
          <li key={term}>
            {term === locked ? (
              <span className="flex min-h-11 items-center rounded-lg bg-stone-200 px-3">{term}</span>
            ) : (
              <button
                type="button"
                aria-label={`Remove ${term}`}
                className="min-h-11 min-w-11 rounded-lg border border-stone-300 bg-white px-3"
                onClick={() => void change({ remove: [term] })}
              >
                {term}
                {fromAi.has(term) && <span className="ml-1 rounded bg-sky-100 px-1 text-xs text-sky-900">AI</span>}
                <span aria-hidden="true" className="ml-2 text-stone-400">
                  ✕
                </span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {isBuiltInRule(rule.key) && (
        <button type="button" className={buttonClass.secondary} onClick={() => void change({ restore: true })}>
          Restore built-in list
        </button>
      )}
    </div>
  );
}

/** One person's rules, with optional removal and term review. */
export function RuleList({
  store,
  person,
  review,
  removable,
}: {
  store: HouseholdStore;
  person: Person;
  review?: boolean;
  removable?: boolean;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (!person.hardRules.length) return <p className="text-stone-600">No hard rules for {person.name}.</p>;
  return (
    <ul className="flex flex-col gap-2">
      {person.hardRules.map((rule) => (
        <li key={rule.key} className="flex flex-col gap-3 rounded-lg border border-stone-300 bg-white p-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="font-semibold">{rule.label}</p>
              <p className="text-sm text-stone-600">
                {RULE_KIND_LABELS[rule.kind]} · {rule.terms.length} {rule.terms.length === 1 ? "food" : "foods"} blocked
                {rule.aiTerms.length > 0 && ` · ${rule.aiTerms.length} added by AI`}
              </p>
            </div>
            {removable && (
              <ConfirmButton
                label="Remove"
                confirm="Tap again"
                onConfirm={() => void store.send("DELETE", rulesUrl(person), { key: rule.key })}
              />
            )}
          </div>
          {rule.terms.length === 0 && (
            <p className="rounded-lg bg-amber-100 p-3 text-amber-950">
              No foods are listed, so this rule blocks nothing yet. Add the foods it excludes.
            </p>
          )}
          {review && (
            <>
              <button
                type="button"
                aria-expanded={open === rule.key}
                className={buttonClass.secondary}
                onClick={() => setOpen(open === rule.key ? null : rule.key)}
              >
                {open === rule.key ? "Hide" : "Review"} {rule.label} list
              </button>
              {open === rule.key && <TermList store={store} person={person} rule={rule} />}
            </>
          )}
        </li>
      ))}
    </ul>
  );
}

export function PendingSuggestions({ store }: { store: HouseholdStore }) {
  const count = store.household.pendingSuggestions;
  if (!count) return null;
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-sky-100 p-3 text-sky-950">
      <p>
        {count === 1 ? "1 rule hasn't" : `${count} rules haven't`} had AI suggestions yet. The built-in lists already
        apply.
      </p>
      <button type="button" className={buttonClass.secondary} onClick={() => void store.suggest()}>
        Get AI suggestions
      </button>
    </div>
  );
}

export const LabelNote = () => (
  <p className="text-sm text-stone-600">Foods are matched by ingredient name. For allergies, always check labels.</p>
);
