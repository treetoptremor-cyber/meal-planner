import { Pantry } from "@/components/pantry/Pantry";
import { runAs } from "@/lib/auth/current-user";
import { requireSession } from "@/lib/auth/server";
import { getPantry } from "@/lib/pantry/store";

export const dynamic = "force-dynamic";

export default async function PantryPage() {
  const user = await requireSession();
  const pantry = await runAs(user, getPantry);
  // An empty pantry opens straight at the typed list.
  return <Pantry initial={pantry} initialMode={pantry.items.length ? null : "type"} />;
}
