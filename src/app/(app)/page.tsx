import { requireSession } from "@/lib/auth/server";

export default async function HomePage() {
  await requireSession();
  return (
    <section className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Your week</h1>
      <p className="text-stone-600">Nothing planned yet. Household setup comes next.</p>
    </section>
  );
}
