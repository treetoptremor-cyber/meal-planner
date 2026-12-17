"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  ["/pantry", "Pantry"],
  ["/prep", "Prep"],
  ["/library", "Library"],
  ["/foods", "Foods"],
  ["/diary", "Notes"],
  ["/profile", "Profile"],
] as const;

/** The app's sections, with a stroke of paint under the one you're in. */
export function AppNav() {
  const path = usePathname();
  return (
    <nav className="flex flex-wrap justify-between border-b border-stone-300/70">
      {TABS.map(([href, label]) => {
        const here = path === href || path.startsWith(`${href}/`);
        return (
          <Link
            key={href}
            href={href}
            aria-current={here ? "page" : undefined}
            className={`inline-flex min-h-12 min-w-11 items-center justify-center px-1 pb-1 font-medium transition-colors ${
              here ? "brushed text-stone-900" : "text-stone-600 hover:text-stone-900"
            }`}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
