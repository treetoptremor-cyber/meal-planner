import type { Metadata } from "next";
import { Profile } from "@/components/household/Profile";
import { aiAllowance, planAllowance } from "@/lib/adapters/ai/limit";
import { connectedProviders } from "@/lib/auth/accounts";
import { isOwner, runAs } from "@/lib/auth/current-user";
import { availableProviders } from "@/lib/auth/oauth";
import { requireSession } from "@/lib/auth/server";
import { getDb } from "@/lib/db";
import { getHousehold } from "@/lib/household/store";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Profile" };

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ taken?: string; account?: string }> }) {
  const user = await requireSession();
  const { taken, account } = await searchParams;
  const db = await getDb();
  const providers = availableProviders();
  const connected = providers.length ? await connectedProviders(user) : [];
  return (
    <Profile
      initial={await runAs(user, getHousehold)}
      showAccount={!!taken || !!account}
      account={{
        owner: isOwner(user),
        allowance: await aiAllowance(db, user),
        plans: await planAllowance(db, user),
        logins: providers.map(({ id, label }) => ({ id, label, connected: connected.includes(id) })),
        taken: providers.find(({ id }) => id === taken)?.label ?? null,
      }}
    />
  );
}
