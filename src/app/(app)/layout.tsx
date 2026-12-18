import Link from "next/link";
import type { ReactNode } from "react";
import { NutritionSource } from "@/components/nutrition/UsdaNote";
import { adapterMode } from "@/lib/adapters/mode";
import { requireSession } from "@/lib/auth/server";

// Every signed-in page goes in this route group.
export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireSession();
  return (
    <div className="mx-auto max-w-xl px-5 py-4">
      <header className="flex items-center justify-between gap-2">
        <Link href="/" className="inline-flex min-h-11 items-center text-lg font-semibold">
          Meal Planner
        </Link>
        <form method="post" action="/api/auth/logout">
          <button type="submit" className="min-h-11 rounded-lg border border-stone-300 bg-white px-4">
            Log out
          </button>
        </form>
      </header>
      <nav className="flex flex-wrap justify-between border-b border-stone-200">
        {[
          ["/pantry", "Pantry"],
          ["/prep", "Prep"],
          ["/library", "Library"],
          ["/foods", "Foods"],
          ["/diary", "Notes"],
          ["/profile", "Profile"],
        ].map(([href, label]) => (
          <Link key={href} href={href} className="inline-flex min-h-11 min-w-11 items-center justify-center px-1 font-medium">
            {label}
          </Link>
        ))}
      </nav>
      <main className="py-6">
        <NutritionSource mock={adapterMode("nutrition") === "mock"}>{children}</NutritionSource>
      </main>
    </div>
  );
}
