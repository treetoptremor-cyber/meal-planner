import Link from "next/link";
import { Week } from "@/components/plan/Week";
import { StillLife } from "@/components/art";
import { RefreshOnShow } from "@/components/RefreshOnShow";
import { requireSession } from "@/lib/auth/server";
import { getHousehold } from "@/lib/household/store";
import { getPantry } from "@/lib/pantry/store";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  await requireSession();
  const { onboarded, people } = await getHousehold();
  return (
    <section className="flex flex-col gap-3">
      <RefreshOnShow />
      <h1 className="text-2xl font-semibold">Your week</h1>
      {onboarded ? (
        <>
          <p>Cooking for {people.map((person) => person.name).join(", ")}.</p>
          <Week pantry={await getPantry()} />
        </>
      ) : (
        <>
          <StillLife className="w-full" />
          <p className="text-stone-600">Tell the app who eats and what they can&apos;t have.</p>
          <Link
            href="/onboarding"
            className="paint-leaf flex min-h-12 items-center justify-center px-5 font-semibold tracking-wide"
          >
            Set up your household
          </Link>
        </>
      )}
    </section>
  );
}
