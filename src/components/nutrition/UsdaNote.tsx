"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import { buttonClass, Sheet } from "@/components/ui";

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
  const mock = useContext(Mock);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" aria-label="Where these numbers come from" className="info" onClick={() => setOpen(true)}>
        <span aria-hidden="true" className="inline-flex size-5 items-center justify-center rounded-full border border-current text-[16px]">i</span>
      </button>
      <Sheet open={open} onClose={() => setOpen(false)} kicker="USDA" title="Where these numbers come from">
        <p role="note" className="text-[15px] leading-[1.5]">
          {mock
            ? "No FoodData Central key is set, so these are example values. With a key, they come from USDA FoodData Central."
            : TEXT[kind]}
        </p>
        <div className="mt-5 flex justify-center">
          <button type="button" className={buttonClass.primary} onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      </Sheet>
    </>
  );
}
