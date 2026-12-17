import { ImportScreen } from "@/components/library/ImportScreen";
import { runAs } from "@/lib/auth/current-user";
import { requireSession } from "@/lib/auth/server";
import { listImports } from "@/lib/library/import";

export const dynamic = "force-dynamic";

export default async function ImportPage() {
  const user = await requireSession();
  return <ImportScreen initial={await runAs(user, listImports)} />;
}
