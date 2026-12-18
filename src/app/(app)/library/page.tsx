import type { Metadata } from "next";
import { Library } from "@/components/library/Library";
import { requireSession } from "@/lib/auth/server";
import { getLibraryState } from "@/lib/library/store";
import { cardId } from "@/lib/library/validation";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Recipe library" };

/** `?card=12` opens the list on that card, and `?edit=12` on its editor. */
export default async function LibraryPage({ searchParams }: { searchParams: Promise<{ card?: string | string[]; edit?: string | string[] }> }) {
  await requireSession();
  const { card, edit } = await searchParams;
  const id = cardId.safeParse(edit ?? card);
  return <Library initial={await getLibraryState()} focus={id.success ? { id: id.data, edit: edit !== undefined } : undefined} />;
}
