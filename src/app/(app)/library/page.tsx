import { Library } from "@/components/library/Library";
import { requireSession } from "@/lib/auth/server";
import { getLibraryState } from "@/lib/library/store";

export const dynamic = "force-dynamic";

export default async function LibraryPage() {
  await requireSession();
  return <Library initial={await getLibraryState()} />;
}
