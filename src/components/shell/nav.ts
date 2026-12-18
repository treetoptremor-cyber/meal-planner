/** The menu's destinations, in the order the design shows them. */
export const DESTINATIONS = [
  { href: "/today", label: "Today" },
  { href: "/", label: "This Week" },
  { href: "/plan", label: "Plan my week" },
  { href: "/pantry", label: "Pantry" },
  { href: "/shopping", label: "Shopping List" },
  { href: "/library", label: "Recipe library" },
  { href: "/prep", label: "Prep" },
  { href: "/foods", label: "Foods" },
  { href: "/notes", label: "Notes" },
  { href: "/profile", label: "Profile" },
] as const;

/** The title a page goes by in the kicker of the page facing it. */
export function pageTitle(pathname: string): string {
  if (pathname === "/") return "This Week";
  const exact = DESTINATIONS.find((place) => place.href !== "/" && (pathname === place.href || pathname.startsWith(`${place.href}/`)));
  if (exact) return exact.label;
  if (pathname.startsWith("/onboarding")) return "Household setup";
  return "Déjeuner";
}
