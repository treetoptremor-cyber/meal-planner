"use client";

import Link from "next/link";
import { Pantry } from "@/components/pantry/Pantry";
import { FacingScene } from "@/components/shell/FacingScene";
import { Pair } from "@/components/shell/Pair";
import { buttonClass } from "@/components/ui";
import type { PantryState } from "@/lib/pantry/types";
import { ShoppingPane } from "./ShoppingPane";
import { Today } from "./Today";
import { PlanStoreProvider, Week } from "./Week";
import { PlanStep, ReviewPage } from "./Planning";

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

/** Today beside This Week. On a phone, `primary` says which of the two the address shows. */
export function TodayWeek({ primary, names, onboarded }: WeekProps & { primary: "left" | "right" }) {
  if (!onboarded) return <HomeSetUp />;
  return (
    <PlanStoreProvider>
      <Pair primary={primary} rightTitle="This Week" left={<Today />} right={<Week names={names} />} />
    </PlanStoreProvider>
  );
}

/** Plan my week beside the meals it makes. */
export function PlanReview({ pantry, onboarded }: WeekProps) {
  if (!onboarded) return <HomeSetUp />;
  return (
    <PlanStoreProvider>
      <Pair
        primary="left"
        rightTitle="Review meals"
        left={<PlanStep pantry={pantry} />}
        right={<ReviewPage />}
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
