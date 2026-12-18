import type { Metadata } from "next";
import { ImportScreen } from "@/components/library/ImportScreen";
import { requireSession } from "@/lib/auth/server";
import { listImports } from "@/lib/library/import";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Import a recipe file" };

export default async function ImportPage() {
  await requireSession();
  return <ImportScreen initial={await listImports()} />;
}
