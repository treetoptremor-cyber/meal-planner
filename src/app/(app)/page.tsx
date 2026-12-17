import Link from "next/link";
import { Week } from "@/components/plan/Week";
import { RefreshOnShow } from "@/components/RefreshOnShow";
import { runAs } from "@/lib/auth/current-user";
import { requireSession } from "@/lib/auth/server";
import { getHousehold } from "@/lib/household/store";
import { getPantry } from "@/lib/pantry/store";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await requireSession();
  const { onboarded, people } = await runAs(user, getHousehold);
  return (
    <section className="flex flex-col gap-3">
      <RefreshOnShow />
      <h1 className="text-2xl font-semibold">Your week</h1>
      {onboarded ? (
        <>
          <p>Cooking for {people.map((person) => person.name).join(", ")}.</p>
          <Week pantry={await runAs(user, getPantry)} />
        </>
      ) : (
        <>
          <p className="text-stone-600">Tell the app who eats and what they can&apos;t have.</p>
          <Link
            href="/onboarding"
            className="flex min-h-12 items-center justify-center rounded-lg bg-emerald-700 px-4 font-semibold text-white"
          >
            Set up your household
          </Link>
        </>
      )}
    </section>
  );
}
