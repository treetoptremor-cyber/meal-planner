import type { ReactNode } from "react";
import { requireSession } from "@/lib/auth/server";

// Every signed-in page goes in this route group.
export default async function AppLayout({ children }: { children: ReactNode }) {
  await requireSession();
  return (
    <div className="mx-auto max-w-xl px-5 py-4">
      <header className="flex items-center justify-between gap-3">
        <span className="text-lg font-semibold">Meal Planner</span>
        <form method="post" action="/api/auth/logout">
          <button type="submit" className="min-h-11 rounded-lg border border-stone-300 bg-white px-4">
            Log out
          </button>
        </form>
      </header>
      <main className="py-6">{children}</main>
    </div>
  );
}
