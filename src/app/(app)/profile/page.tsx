import { Profile } from "@/components/household/Profile";
import { connectedProviders } from "@/lib/auth/accounts";
import { runAs } from "@/lib/auth/current-user";
import { availableProviders } from "@/lib/auth/oauth";
import { requireSession } from "@/lib/auth/server";
import { getHousehold } from "@/lib/household/store";

export const dynamic = "force-dynamic";

export default async function ProfilePage({ searchParams }: { searchParams: Promise<{ login?: string }> }) {
  const user = await requireSession();
  const providers = availableProviders();
  const connected = providers.length ? await connectedProviders(user) : [];
  const taken = (await searchParams).login === "taken";
  return (
    <div className="flex flex-col gap-8">
      <Profile initial={await runAs(user, getHousehold)} />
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
