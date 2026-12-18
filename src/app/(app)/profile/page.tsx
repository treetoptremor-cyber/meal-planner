import { Profile } from "@/components/household/Profile";
import { aiAllowance, planAllowance } from "@/lib/adapters/ai/limit";
import { connectedProviders } from "@/lib/auth/accounts";
import { isOwner, runAs } from "@/lib/auth/current-user";
import { availableProviders } from "@/lib/auth/oauth";
import { requireSession } from "@/lib/auth/server";
import { getDb } from "@/lib/db";
import { getHousehold } from "@/lib/household/store";

export const dynamic = "force-dynamic";

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ login?: string }> }) {
  const user = await requireSession();
  const providers = availableProviders();
  const connected = providers.length ? await connectedProviders(user) : [];
  const taken = (await searchParams).login === "taken";
  const allowance = await aiAllowance(await getDb(), user);
  const plans = await planAllowance(await getDb(), user);
  return (
    <div className="flex flex-col gap-8">
      <Profile initial={await runAs(user, getHousehold)} canSave={isOwner(user)} />
      {allowance && (
        <section className="flex flex-col gap-1">
          <h2 className="text-lg font-semibold">AI requests</h2>
          <p>
            {allowance.left} of {allowance.of} left. Resets {allowance.resets}.
          </p>
          {plans && (
            <p>
              Planning a week has its own allowance: {plans.left} of {plans.of} left today.
            </p>
          )}
          <p className="text-sm text-stone-600">
            Reading a pantry photo and logging food in your own words use these. Everything else works without them.
          </p>
        </section>
      )}
      {providers.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">Ways to sign in</h2>
          {taken && (
            <p role="alert" className="text-red-700">
              That login already opens a different account here.
            </p>
          )}
          {providers.map(({ id, label }) =>
            connected.includes(id) ? (
              <p key={id}>{label} is connected.</p>
            ) : (
              <a
                key={id}
                href={`/api/auth/${id}?link=1`}
                className="flex min-h-12 items-center justify-center rounded-lg border border-stone-300 bg-white px-4 font-semibold"
              >
                Connect {label}
              </a>
            ),
          )}
        </section>
      )}
    </div>
  );
}
