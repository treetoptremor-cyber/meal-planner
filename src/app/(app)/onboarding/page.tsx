import type { Metadata } from "next";
import { Wizard } from "@/components/household/Wizard";
import { requireSession } from "@/lib/auth/server";
import { getHousehold } from "@/lib/household/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Household setup" };

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  await requireSession();
  const step = Number((await searchParams).step);
  return <Wizard initial={await getHousehold()} initialStep={Number.isInteger(step) && step > 0 ? step : 1} />;
}
