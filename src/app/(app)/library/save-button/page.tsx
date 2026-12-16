import { SaveButtonSetup } from "@/components/library/SaveButtonSetup";
import { requireSession } from "@/lib/auth/server";
import { getSaveKey } from "@/lib/library/save";

export const dynamic = "force-dynamic";

export default async function SaveButtonPage() {
  await requireSession();
  return <SaveButtonSetup initialKey={await getSaveKey()} />;
}
