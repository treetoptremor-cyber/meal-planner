import Link from "next/link";
import { RefreshOnShow } from "@/components/RefreshOnShow";
import { requireSession } from "@/lib/auth/server";
import { getHousehold } from "@/lib/household/store";
import { listPantry } from "@/lib/pantry/store";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  await requireSession();
  const { onboarded, people } = await getHousehold();
  const pantryEmpty = (await listPantry()).length === 0;
  return (
    <section className="flex flex-col gap-3">
      <RefreshOnShow />
      <h1 className="text-2xl font-semibold">Your week</h1>
      {onboarded ? (
        <>
          <p className="text-stone-600">Nothing planned yet. The planner comes next.</p>
          <p>Cooking for {people.map((person) => person.name).join(", ")}.</p>
          {pantryEmpty && (
            <Link
              href="/pantry"
              className="flex min-h-12 items-center justify-center rounded-lg bg-emerald-700 px-4 font-semibold text-white"
            >
              Fill your pantry
            </Link>
          )}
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
