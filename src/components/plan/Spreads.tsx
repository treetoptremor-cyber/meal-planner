"use client";

import Link from "next/link";
import { Pantry } from "@/components/pantry/Pantry";
import { Pair } from "@/components/shell/Pair";
import { buttonClass } from "@/components/ui";
import type { PantryState } from "@/lib/pantry/types";
import { ShoppingPane } from "./ShoppingPane";
import { Today } from "./Today";
import { PlanStoreProvider, Week } from "./Week";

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
export function WeekPage({ pantry, names, title = "Your week", mode = "week" }: { pantry: PantryState; names: string[]; title?: string; mode?: "week" | "plan" }) {
  return (
    <section className="flex flex-col gap-3 py-2">
      <h1 className="text-2xl">{title}</h1>
      <p>Cooking for {names.join(", ")}.</p>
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

/** Plan my week beside the meals it makes. */
export function PlanReview({ pantry, names, onboarded }: WeekProps) {
  if (!onboarded) return <HomeSetUp />;
  return (
    <PlanStoreProvider>
      <Pair
        primary="left"
        rightTitle="Review meals"
        left={<WeekPage pantry={pantry} names={names} title="Plan my week" mode="plan" />}
        right={<WeekPage pantry={pantry} names={names} title="Review meals" />}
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
    </section>
  );
}
