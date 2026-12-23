"use client";

import { useSyncExternalStore } from "react";
import { paintingPair, paintingsFor } from "@/lib/art";
import type { MealView, PlanState } from "@/lib/plan/types";

// Dishes typed in and not saved yet, by meal, for one week. They live in this tab's own storage,
// because on a phone Today, This Week and Review are separate pages that share them.

type Drafts = Readonly<Record<string, string>>;

const NONE: Drafts = {};
const known = new Map<string, Drafts>();
const listeners = new Set<() => void>();
const keyOf = (week: string) => `typed-dishes:${week}`;

function read(week: string): Drafts {
  let drafts = known.get(week);
  if (!drafts) {
    try {
      const stored: unknown = JSON.parse(sessionStorage.getItem(keyOf(week)) ?? "{}");
      drafts = Object.fromEntries(
        Object.entries(stored && typeof stored === "object" ? stored : {}).filter(([, text]) => typeof text === "string"),
      );
    } catch {
      drafts = NONE;
    }
    known.set(week, drafts);
  }
  return drafts;
}

function write(week: string, drafts: Drafts) {
  known.set(week, drafts);
  try {
    if (Object.keys(drafts).length) sessionStorage.setItem(keyOf(week), JSON.stringify(drafts));
    else sessionStorage.removeItem(keyOf(week));
  } catch {
    // Storage is off: the drafts last as long as the page.
  }
  listeners.forEach((listener) => listener());
}

export const setDraft = (week: string, meal: number, text: string) => write(week, { ...read(week), [meal]: text });

export function dropDrafts(week: string, meals: readonly number[]) {
  const gone = new Set(meals.map(String));
  write(week, Object.fromEntries(Object.entries(read(week)).filter(([meal]) => !gone.has(meal))));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

/** Whether a dish can be typed in for this meal now. */
export const canType = (plan: PlanState, meal: MealView) =>
  plan.canType && meal.status === "planned" && !meal.leftoversEaten && (meal.kind === "leftover" || !meal.locked);

/** The unsaved dishes of the week on screen, by meal id, for meals that can still change. */
export function useDrafts(plan: PlanState | null): ReadonlyMap<number, string> {
  const drafts = useSyncExternalStore(
    subscribe,
    () => (plan ? read(plan.week) : NONE),
    () => NONE,
  );
  if (!plan) return new Map();
  return new Map(
    plan.days.flatMap((day) =>
      day.meals.flatMap((meal): [number, string][] => (drafts[meal.id] && canType(plan, meal) ? [[meal.id, drafts[meal.id]]] : [])),
    ),
  );
}

/** The painting beside each of these meals, as listed. A dish not saved yet goes by its typed words. */
export function useMealPaintings(plan: PlanState | null, meals: readonly MealView[]) {
  const drafts = useDrafts(plan);
  const paintings = paintingsFor(
    meals.map((meal) => {
      const draft = drafts.get(meal.id);
      return draft ? paintingPair({ title: draft, slot: meal.slot }) : meal.painting;
    }),
  );
  return new Map(meals.map((meal, index) => [meal.id, paintings[index]]));
}
