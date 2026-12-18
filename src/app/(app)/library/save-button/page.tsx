import type { Metadata } from "next";
import { SaveButtonSetup } from "@/components/library/SaveButtonSetup";
import { requireSession } from "@/lib/auth/server";
import { getSaveKey } from "@/lib/library/save";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Save button" };

export default async function SaveButtonPage() {
  await requireSession();
  return <SaveButtonSetup initialKey={await getSaveKey()} />;
}
