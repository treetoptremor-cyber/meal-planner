import { Prep } from "@/components/prep/Prep";
import { requireSession } from "@/lib/auth/server";

export const dynamic = "force-dynamic";

export default async function PrepPage() {
  await requireSession();
  // Which week it is depends on the phone's date, so the screen loads itself.
  return <Prep />;
}
