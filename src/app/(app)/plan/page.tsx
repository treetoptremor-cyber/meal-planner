import type { Metadata } from "next";
import { RefreshOnShow } from "@/components/RefreshOnShow";
import { PlanReview } from "@/components/plan/Spreads";
import { requireSession } from "@/lib/auth/server";
import { getHousehold } from "@/lib/household/store";
import { getPantry } from "@/lib/pantry/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Plan my week" };

export default async function PlanPage() {
  await requireSession();
  const { onboarded, people } = await getHousehold();
  return (
    <>
      <RefreshOnShow />
      <PlanReview onboarded={onboarded} names={people.map((person) => person.name)} pantry={await getPantry()} />
    </>
  );
}
