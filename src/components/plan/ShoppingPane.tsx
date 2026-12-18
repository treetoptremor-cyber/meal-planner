"use client";

import { Week } from "./Week";
import type { PantryState } from "@/lib/pantry/types";

/** The shopping list as its own page. */
export function ShoppingPane({ pantry }: { pantry: PantryState }) {
  return (
    <section className="flex flex-col gap-3 py-2">
      <h1 className="text-2xl">Shopping List</h1>
      <Week pantry={pantry} mode="shopping" />
    </section>
  );
}
