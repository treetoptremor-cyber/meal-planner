import type { Metadata } from "next";
import { Diary } from "@/components/intake/Diary";
import { requireSession } from "@/lib/auth/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Notes" };

export default async function NotesPage() {
  await requireSession();
  return <Diary />;
}
