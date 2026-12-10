import { Servings } from "@/components/intake/Servings";
import type { MealView, PlanState } from "@/lib/plan/types";
import type { PlanStore } from "./Week";

/** Who ate a cooked or eaten meal, and how much. Each change is saved to their diary. */
export function WhoAte({ store, plan, meal }: { store: PlanStore; plan: PlanState; meal: MealView }) {
  function set(personId: number, servings: number) {
    const others = meal.ate.filter((entry) => entry.personId !== personId);
    const ate = servings > 0 ? [...others, { personId, servings }] : others;
    void store.send("PUT", `/api/plan/meals/${meal.id}/ate`, { ate });
  }
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 font-semibold">Who ate</legend>
      {plan.people.map((person) => (
        <div key={person.id} className="flex items-center justify-between gap-2">
          <span className="min-w-0">{person.name}</span>
          <Servings
            value={meal.ate.find((entry) => entry.personId === person.id)?.servings ?? 0}
            whose={person.name}
            allowNone
            disabled={store.disabled}
            onChange={(servings) => set(person.id, servings)}
          />
        </div>
      ))}
      <p className="text-sm text-stone-600">Servings go into each person&apos;s diary. 0 means they didn&apos;t eat it.</p>
    </fieldset>
  );
}
