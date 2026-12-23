"use client";

import { useState } from "react";
import { ConfirmButton, Field, inputClass, Notice, Toggle } from "@/components/ui";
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
      <legend className="section-head !mt-0 mb-2">{title}</legend>
      <div className="flex flex-wrap gap-2">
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
        <div className="flex flex-col items-start gap-1">
          <Field label="Kind of rule">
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
          </Field>
          <button type="submit" className="link shrink-0">
            Add rule
          </button>
        </div>
      </form>
    </div>
  );
}

export function TermList({ store, person, rule }: { store: HouseholdStore; person: Person; rule: HardRule }) {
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
        className="flex flex-col items-start gap-1"
        onSubmit={(event) => {
          event.preventDefault();
          const add = text
            .split(",")
            .map((term) => term.trim())
            .filter(Boolean);
          if (add.length) void change({ add }, () => setText(""));
        }}
      >
        <Field label="Add a food">
          <input
            aria-label={`Add a food to ${rule.label}`}
            className={inputClass}
            value={text}
            placeholder="Add a food"
            onChange={(event) => setText(event.target.value)}
          />
        </Field>
        <button type="submit" className="link shrink-0">
          Add food
        </button>
      </form>
      <p className="text-sm text-stone-600">Tap a food to take it off the list.</p>
      <ul aria-label={`Foods blocked by ${rule.label}`} className="flex max-h-72 flex-wrap gap-2 overflow-y-auto">
        {terms.map((term) => (
          <li key={term}>
            {term === locked ? (
              <span className="chip" aria-label={`${term} (always blocked)`}>
                {term}
              </span>
            ) : (
              <button
                type="button"
                aria-label={`Remove ${term}`}
                className="chip"
                aria-pressed="true"
                onClick={() => void change({ remove: [term] })}
              >
                {term}
                {fromAi.has(term) && <span className="ml-1 text-xs">· AI</span>}
                <span aria-hidden="true" className="ml-2 text-stone-400">
                  ✕
                </span>
              </button>
            )}
          </li>
        ))}
      </ul>
      {isBuiltInRule(rule.key) && (
        <button type="button" className="link self-start" onClick={() => void change({ restore: true })}>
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
  onReview,
}: {
  store: HouseholdStore;
  person: Person;
  review?: boolean;
  removable?: boolean;
  onReview?: (key: string) => void;
}) {
  const [open, setOpen] = useState<string | null>(null);
  if (!person.hardRules.length) return <p className="text-stone-600">No hard rules for {person.name}.</p>;
  return (
    <ul className="flex flex-col">
      {person.hardRules.map((rule) => (
        <li key={rule.key} className="flex flex-col gap-2 border-b border-stone-200 pb-2">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 py-2">
              <h3 className="text-[21px]">{rule.label}</h3>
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
            <Notice tone="warning">No foods are listed, so this rule blocks nothing yet. Add the foods it excludes.</Notice>
          )}
          {review && (
            <>
              <div className="tools">
                <button
                  type="button"
                  aria-expanded={open === rule.key}
                  className="link"
                  onClick={() => (onReview ? onReview(rule.key) : setOpen(open === rule.key ? null : rule.key))}
                >
                  {open === rule.key ? "Hide" : "Review"} {rule.label} list
                </button>
              </div>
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
    <div className="flex flex-col gap-1">
      <p>
        {count === 1 ? "1 rule hasn't" : `${count} rules haven't`} had AI suggestions yet. The built-in lists already apply.
      </p>
      <div className="tools">
        <button type="button" className="link" onClick={() => void store.suggest()}>
          Get AI suggestions
        </button>
      </div>
    </div>
  );
}

export const LabelNote = () => (
  <Notice tone="bad" role="note">
    Foods are matched by ingredient name. For allergies, always check labels.
  </Notice>
);
