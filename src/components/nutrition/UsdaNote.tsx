"use client";

import { createContext, useContext, useId, type ReactNode } from "react";

const Mock = createContext(false);

/** Tells the footnotes below it whether nutrition values are real or examples. */
export function NutritionSource({ mock, children }: { mock: boolean; children: ReactNode }) {
  return <Mock.Provider value={mock}>{children}</Mock.Provider>;
}

const TEXT = {
  counted:
    "Nutrition values come from USDA FoodData Central, added up from the amount of each food. Amounts can be estimated, so totals are approximate.",
  per100g: "Nutrition values come from USDA FoodData Central and are per 100 g.",
  label: "Nutrition values come from the product's label, as listed in USDA FoodData Central.",
};

/** The (i) beside nutrition values that come from USDA. Never put it on AI estimates alone. */
export function UsdaNote({ kind = "counted" }: { kind?: keyof typeof TEXT }) {
  const id = useId();
  const mock = useContext(Mock);
  return (
    <>
      <button
        type="button"
        popoverTarget={id}
        aria-label="Where these numbers come from"
        className="-my-2 inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center"
      >
        <span aria-hidden="true" className="flex h-5 w-5 items-center justify-center rounded-full border border-stone-400 font-serif text-xs font-semibold italic text-stone-600">
          i
        </span>
      </button>
      <span
        id={id}
        popover="auto"
        role="note"
        className="m-auto max-w-[min(20rem,calc(100vw-2.5rem))] card p-4 text-left text-sm font-normal not-italic text-stone-800 !shadow-[0_24px_60px_-24px_rgb(35_35_46/0.55)] backdrop:bg-stone-900/25 backdrop:backdrop-blur-[2px]"
      >
        {mock ? "No FoodData Central key is set, so these are example values. With a key, they come from USDA FoodData Central." : TEXT[kind]}
      </span>
    </>
  );
}
