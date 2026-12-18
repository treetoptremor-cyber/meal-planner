import type { Metadata } from "next";
import { Profile } from "@/components/household/Profile";
import { requireSession } from "@/lib/auth/server";
import { getHousehold } from "@/lib/household/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage() {
  await requireSession();
  return <Profile initial={await getHousehold()} />;
}
