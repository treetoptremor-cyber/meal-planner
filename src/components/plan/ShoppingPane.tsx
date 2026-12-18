"use client";

import { PageHead } from "@/components/ui";
import { Week } from "./Week";
import type { PantryState } from "@/lib/pantry/types";

/** The shopping list as its own page. */
export function ShoppingPane({ pantry }: { pantry: PantryState }) {
  return (
    <section className="flex flex-col gap-1">
      <PageHead kicker="This week" title="Shopping List" dish={10} />
      <Week pantry={pantry} mode="shopping" />
    </section>
  );
}
