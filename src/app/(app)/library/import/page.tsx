import type { Metadata } from "next";
import { ImportScreen } from "@/components/library/ImportScreen";
import { runAs } from "@/lib/auth/current-user";
import { requireOwnerPage } from "@/lib/auth/server";
import { listImports } from "@/lib/library/import";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Import a recipe file" };

export default async function ImportPage() {
  const user = await requireOwnerPage();
  return <ImportScreen initial={await runAs(user, listImports)} />;
}
