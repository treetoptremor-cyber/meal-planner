import type { Metadata } from "next";
import { PantryShopping } from "@/components/plan/Spreads";
import { runAs } from "@/lib/auth/current-user";
import { requireSession } from "@/lib/auth/server";
import { getPantry } from "@/lib/pantry/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pantry" };

export default async function PantryPage() {
  const user = await requireSession();
  const pantry = await runAs(user, getPantry);
  // An empty pantry opens straight at the typed list.
  return <PantryShopping primary="left" pantry={pantry} initialMode={pantry.items.length ? null : "type"} />;
}
