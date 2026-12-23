import type { Metadata } from "next";
import { SaveButtonSetup } from "@/components/library/SaveButtonSetup";
import { runAs } from "@/lib/auth/current-user";
import { requireOwnerPage } from "@/lib/auth/server";
import { getSaveKey } from "@/lib/library/save";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Save button" };

export default async function SaveButtonPage() {
  const user = await requireOwnerPage();
  return <SaveButtonSetup initialKey={await runAs(user, getSaveKey)} />;
}
