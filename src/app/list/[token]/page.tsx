import type { Metadata } from "next";
import { SharedListPage } from "@/components/shared/SharedListPage";
import { isDate } from "@/lib/pantry/amounts";
import { mondayOf } from "@/lib/plan/week";

export const dynamic = "force-dynamic";
// The link is the list's key: it isn't sent on to other sites, and nothing indexes it.
export const metadata: Metadata = { title: "Shopping List", referrer: "no-referrer", robots: { index: false, follow: false } };

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ week?: string | string[] }> };

/** A shopping list shared by link. Open to anyone with the link; the API checks it is still shared. */
export default async function Page({ params, searchParams }: Props) {
  const { token } = await params;
  const { week } = await searchParams;
  const asked = typeof week === "string" && isDate(week) ? mondayOf(week) : null;
  return <SharedListPage token={token} askedWeek={asked} />;
}
