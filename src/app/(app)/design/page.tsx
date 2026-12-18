import type { Metadata } from "next";
import { Controls } from "@/components/Controls";
import { requireSession } from "@/lib/auth/server";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Fields and controls" };

/** The shared controls and states in one place, for checking them by eye and by test. Not in the menu. */
export default async function DesignPage() {
  await requireSession();
  return <Controls />;
}
