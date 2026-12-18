import type { Metadata } from "next";
import { PantryShopping } from "@/components/plan/Spreads";
import { requireSession } from "@/lib/auth/server";
import { getPantry } from "@/lib/pantry/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Pantry" };

export default async function PantryPage() {
  await requireSession();
  const pantry = await getPantry();
  // An empty pantry opens straight at the typed list.
  return <PantryShopping primary="left" pantry={pantry} initialMode={pantry.items.length ? null : "type"} />;
}
