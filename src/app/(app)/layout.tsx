import Link from "next/link";
import type { ReactNode } from "react";
import { AppNav } from "@/components/AppNav";
import { SunMark } from "@/components/art";
import { NutritionSource } from "@/components/nutrition/UsdaNote";
import { adapterMode } from "@/lib/adapters/mode";
import { requireSession } from "@/lib/auth/server";

// Every signed-in page goes in this route group.
export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireSession();
  return (
    <div className="mx-auto max-w-xl px-5 pt-3 pb-4">
      <header className="flex items-center justify-between gap-2">
        <Link
          href="/"
          className="inline-flex min-h-12 items-center gap-2 font-display text-[1.35rem] font-medium italic tracking-tight text-stone-900 [font-variation-settings:'SOFT'_100]"
        >
          <SunMark className="size-8 shrink-0" />
          Meal Planner
        </Link>
        <form method="post" action="/api/auth/logout">
          <button
            type="submit"
            className="min-h-11 min-w-11 rounded-full px-4 text-sm font-medium text-stone-600 underline decoration-stone-300 underline-offset-4 hover:text-stone-900"
          >
            Log out
          </button>
        </form>
      </header>
      <AppNav />
      <main className="py-6">
        <NutritionSource mock={adapterMode("nutrition") === "mock"}>{children}</NutritionSource>
      </main>
    </div>
  );
}
