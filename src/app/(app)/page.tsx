import type { Metadata } from "next";
import { RefreshOnShow } from "@/components/RefreshOnShow";
import { TodayWeek } from "@/components/plan/Spreads";
import { runAs } from "@/lib/auth/current-user";
import { requireSession } from "@/lib/auth/server";
import { getHousehold } from "@/lib/household/store";
import { getPantry } from "@/lib/pantry/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "This Week" };

export default async function HomePage() {
  const user = await requireSession();
  const { onboarded, people } = await runAs(user, getHousehold);
  return (
    <>
      <RefreshOnShow />
      <TodayWeek primary="right" onboarded={onboarded} names={people.map((person) => person.name)} pantry={await runAs(user, getPantry)} />
    </>
  );
}
