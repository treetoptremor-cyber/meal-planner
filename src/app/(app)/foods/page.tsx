import type { Metadata } from "next";
import { Foods } from "@/components/nutrition/Foods";
import { runAs } from "@/lib/auth/current-user";
import { requireSession } from "@/lib/auth/server";
import { getFoodsState } from "@/lib/nutrition/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Foods" };

export default async function FoodsPage() {
  const user = await requireSession();
  return <Foods initial={await runAs(user, getFoodsState)} />;
}
