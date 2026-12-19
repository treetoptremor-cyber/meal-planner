"use client";

import { formatDate, formatWeight } from "@/lib/pantry/amounts";
import { SLOT_LABELS, type PlanState, type WeekPrepView } from "@/lib/plan/types";
import { dayName } from "@/lib/plan/week";
import type { PlanStore } from "./Week";

const shortDate = (date: string) => formatDate(date).replace(/, \d{4}$/, "");

function leftover(prep: WeekPrepView, units: PlanState["units"]): string | null {
  if (prep.leftGrams === null) return null;
  const amount = formatWeight(prep.leftGrams, units);
  return prep.expires
    ? `About ${amount} would be left when its use-by date comes.`
    : `About ${amount} is left after this week's meals.`;
}

/** What becomes of each prep this week: the meals that use it, or why none does. */
export function WeekPreps({ store, plan, standalone = false }: { store: PlanStore; plan: PlanState; standalone?: boolean }) {
  if (!plan.preps.length) return null;
  const grouped = [
    ...plan.preps.filter((prep) => prep.status === "made"),
    ...plan.preps.filter((prep) => prep.status === "planned"),
  ];
  return (
    <section className="flex flex-col gap-2" aria-label="This week's preps">
      {!standalone && <h3 className="section-head !mb-0">This week&apos;s preps</h3>}
      <ul className="flex flex-col" aria-label="This week's preps">
        {grouped.map((prep, index) => {
          const spare = leftover(prep, plan.units);
          return (
            <li key={prep.id} className="flex flex-col gap-1 border-b border-stone-200 py-3 [overflow-wrap:anywhere]">
              {grouped[index - 1]?.status !== prep.status && (
                <h4 className="section-head !mt-1">{prep.status === "made" ? "In your pantry" : "To make"}</h4>
              )}
              <span className="font-serif text-[17px] first-letter:uppercase">{prep.name}</span>
              <span className="text-sm text-stone-600 empty:hidden first-letter:uppercase">
                {[
                  prep.status === "planned" && prep.from && `ready ${shortDate(prep.from)}`,
                  prep.until && `use by ${shortDate(prep.until)}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
              {prep.meals.length > 0 && (
                <span className="text-sm">
                  Used in{" "}
                  {prep.meals.map((meal) => `${dayName(meal.date)} ${SLOT_LABELS[meal.slot].toLowerCase()}`).join(", ")}.
                </span>
              )}
              {prep.problem && <span className="text-sm text-amber-800">{prep.problem}</span>}
              {spare && <span className="text-sm text-amber-800">{spare}</span>}
              {prep.leftOut && (
                <>
                  <span className="text-sm text-stone-600 empty:hidden first-letter:uppercase">Not planned around.</span>
                  <button
                    type="button"
                    className="link self-start"
                    disabled={store.disabled}
                    onClick={() =>
                      void store.send("PATCH", "/api/plan/preps", { week: plan.week, id: prep.id, use: true }, "Saving…")
                    }
                  >
                    Plan around it
                  </button>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
