import { SaveButtonSetup } from "@/components/library/SaveButtonSetup";
import { runAs } from "@/lib/auth/current-user";
import { requireOwnerPage } from "@/lib/auth/server";
import { getSaveKey } from "@/lib/library/save";

export const dynamic = "force-dynamic";

export default async function SaveButtonPage() {
  const user = await requireOwnerPage();
  return <SaveButtonSetup initialKey={await runAs(user, getSaveKey)} />;
}
