import type { Metadata } from "next";
import { RefreshOnShow } from "@/components/RefreshOnShow";
import { TodayWeek } from "@/components/plan/Spreads";
import { requireSession } from "@/lib/auth/server";
import { getHousehold } from "@/lib/household/store";
import { getPantry } from "@/lib/pantry/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "This Week" };

export default async function HomePage() {
  await requireSession();
  const { onboarded, people } = await getHousehold();
  return (
    <>
      <RefreshOnShow />
      <TodayWeek primary="right" onboarded={onboarded} names={people.map((person) => person.name)} pantry={await getPantry()} />
    </>
  );
}
