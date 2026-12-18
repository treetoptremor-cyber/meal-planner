"use client";

import Link from "next/link";
import { Pantry } from "@/components/pantry/Pantry";
import { useNotebook } from "@/components/shell/context";
import { FacingScene } from "@/components/shell/FacingScene";
import { Pair } from "@/components/shell/Pair";
import { buttonClass } from "@/components/ui";
import { localToday } from "@/lib/pantry/amounts";
import type { PantryState } from "@/lib/pantry/types";
import { ShoppingPane } from "./ShoppingPane";
import { Today } from "./Today";
import { AnythingNew, PlanStoreProvider, usePlanStore, Week } from "./Week";
import { WeekPreps } from "./WeekPreps";

interface WeekProps {
  pantry: PantryState;
  /** Who is cooked for, for the line under the heading. */
  names: string[];
  onboarded: boolean;
}

function SetUp() {
  return (
    <>
      <p className="text-stone-600">Tell the app who eats and what they can&apos;t have.</p>
      <Link href="/onboarding" className={buttonClass.primary}>
        Set up your household
      </Link>
    </>
  );
}

/** This Week, the way it has always been: the week's meals and its shopping list. */
export function WeekPage({
  pantry,
  names,
  title = "Your week",
  mode = "week",
}: {
  pantry: PantryState;
  names: string[];
  title?: string;
  mode?: "week" | "plan" | "review";
}) {
  return (
    <section className="flex flex-col gap-3 py-2">
      <h1 className="text-2xl">{title}</h1>
      {mode !== "review" && <p>Cooking for {names.join(", ")}.</p>}
      <Week pantry={pantry} mode={mode} />
    </section>
  );
}

/** Today beside This Week. On a phone, `primary` says which of the two the address shows. */
export function TodayWeek({ primary, pantry, names, onboarded }: WeekProps & { primary: "left" | "right" }) {
  if (!onboarded) return <HomeSetUp />;
  return (
    <PlanStoreProvider>
      <Pair primary={primary} rightTitle="This Week" left={<Today />} right={<WeekPage pantry={pantry} names={names} />} />
    </PlanStoreProvider>
  );
}

/**
 * With two pages, Plan my week is the batch-preps step: what is new in the pantry, and the preps
 * the week is built around. It is the whole planning screen on a phone, where there is one page.
 */
function PlanStep({ pantry, names }: { pantry: PantryState; names: string[] }) {
  const spread = Boolean(useNotebook()?.spread);
  const { store } = usePlanStore();
  const { plan } = store;
  if (!spread) return <WeekPage pantry={pantry} names={names} title="Plan my week" mode="plan" />;
  return (
    <section className="flex flex-col gap-3 py-2">
      <h1 className="text-2xl">Plan my week</h1>
      <p>Cooking for {names.join(", ")}.</p>
      {!plan ? (
        <p className="text-stone-600">{store.ready ? "The plan didn't load. Try the facing page." : "Loading the plan…"}</p>
      ) : plan.planned ? (
        <>
          <h2 className="text-xl">Choose your batch preps</h2>
          <p className="text-stone-600">
            This week is planned around the preps below. Its meals are on the facing page, and Re-plan unlocked there plans them again.
          </p>
          {plan.preps.length === 0 && <p className="text-sm text-stone-600">No preps are in this week&apos;s plan.</p>}
          <WeekPreps store={store} plan={plan} />
          <div>
            <Link href="/prep" className={`${buttonClass.secondary} inline-flex items-center`}>
              Open Prep
            </Link>
          </div>
        </>
      ) : (
        <AnythingNew
          key={plan.week}
          week={plan.week}
          initial={pantry}
          disabled={store.disabled}
          onPlan={(preps) => void store.sendWithProgress("POST", "/api/plan", { week: plan.week, preps, today: localToday() }, "Planning your meals…")}
        />
      )}
    </section>
  );
}

/** Plan my week beside the meals it makes. */
export function PlanReview({ pantry, names, onboarded }: WeekProps) {
  if (!onboarded) return <HomeSetUp />;
  return (
    <PlanStoreProvider>
      <Pair
        primary="left"
        rightTitle="Review meals"
        left={<PlanStep pantry={pantry} names={names} />}
        right={<WeekPage pantry={pantry} names={names} title="Review meals" mode="review" />}
      />
    </PlanStoreProvider>
  );
}

/** The pantry beside the shopping list. */
export function PantryShopping({ primary, pantry, initialMode }: { primary: "left" | "right"; pantry: PantryState; initialMode: "type" | null }) {
  return (
    <PlanStoreProvider>
      <Pair
        primary={primary}
        rightTitle="Shopping List"
        left={<Pantry initial={pantry} initialMode={initialMode} />}
        right={<ShoppingPane pantry={pantry} />}
      />
    </PlanStoreProvider>
  );
}

function HomeSetUp() {
  return (
    <section className="flex flex-col gap-3 py-2">
      <h1 className="text-2xl">Your week</h1>
      <SetUp />
      <FacingScene />
    </section>
  );
}
