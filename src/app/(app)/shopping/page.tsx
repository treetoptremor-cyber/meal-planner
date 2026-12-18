import type { Metadata } from "next";
import { RefreshOnShow } from "@/components/RefreshOnShow";
import { PantryShopping } from "@/components/plan/Spreads";
import { requireSession } from "@/lib/auth/server";
import { getPantry } from "@/lib/pantry/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Shopping List" };

export default async function ShoppingPage() {
  await requireSession();
  return (
    <>
      <RefreshOnShow />
      <PantryShopping primary="right" pantry={await getPantry()} initialMode={null} />
    </>
  );
}
