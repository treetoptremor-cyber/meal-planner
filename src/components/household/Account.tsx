"use client";

import { useState } from "react";
import { ActionBar } from "@/components/shell/ActionBar";
import { ProviderButtons, ProviderMark, type ProviderOption } from "@/components/shell/ProviderButtons";
import { Notice, PageHead } from "@/components/ui";
import type { AiAllowance } from "@/lib/adapters/ai/limit";
import { clearOffline } from "@/lib/offline-list";

/** What Profile shows about the account itself, apart from the household. */
export interface AccountView {
  owner: boolean;
  /** What is left of someone's AI requests. Null for the owner, who has no allowance. */
  allowance: AiAllowance | null;
  plans: { left: number; of: number } | null;
  /** The ways of signing in that are set up here. */
  logins: (ProviderOption & { connected: boolean })[];
  /** The login they tried to connect, when it already opens another account. */
  taken: string | null;
}

/** The Account row's second line on Profile. */
export function accountDetail({ allowance }: AccountView): string {
  if (!allowance) return "Owner · Ways to sign in";
  const { left, of, first, appResets } = allowance;
  if (!left) return first ? "No AI requests left" : "No AI requests left today";
  return appResets ? `${left} of ${of} left · App limit reached` : `${left} of ${of} AI requests left`;
}

function Allowance({ allowance, plans }: { allowance: AiAllowance; plans: AccountView["plans"] }) {
  const { left, of, resets, first, appResets } = allowance;
  return (
    <section className="border-y border-[var(--rule)] py-4">
      <h2 className="section-head !mt-0">{first ? "Your first 24 hours" : "AI requests today"}</h2>
      <p className={`allowance ${left ? "" : "allowance-out"}`}>
        {left} of {of} left
      </p>
      <div className="meter" aria-hidden="true">
        <span style={{ width: `${(100 * left) / of}%` }} />
      </div>
      <p className="field-help">{first ? `Your daily allowance starts ${resets}.` : `Resets ${resets}.`}</p>
      {(!left || appResets) && (
        <div className="mt-2">
          <Notice>
            {left
              ? `The app has reached its daily limit. You still have ${left} of your own, but AI is unavailable until the app resets ${appResets}.`
              : `You've used ${first ? "your" : "today's"} requests. You can still swap meals, browse recipes and use your shopping list.`}
          </Notice>
        </div>
      )}
      <p className="field-help mt-2">
        Reading a pantry list or photo, asking for a new meal and logging food in your own words can use AI requests.
        {plans && ` Planning a week has its own allowance: ${plans.left} of ${plans.of} left today.`}
      </p>
    </section>
  );
}

/** Who is signed in, what AI they have left, how they sign in, and Log out. */
export function Account({ account, onBack }: { account: AccountView; onBack: (() => void) | null }) {
  const [logout, setLogout] = useState<"busy" | "failed" | null>(null);
  const connected = account.logins.filter((login) => login.connected);
  const others = account.logins.filter((login) => !login.connected);

  async function logOut() {
    setLogout("busy");
    try {
      const response = await fetch("/api/auth/logout", { method: "POST" });
      // Already logged out counts too: the login page is where they belong.
      if (response.redirected || response.status === 401) {
        clearOffline();
        return window.location.assign(new URL("/login", window.location.href));
      }
    } catch {
      // Told below.
    }
    setLogout("failed");
  }

  return (
    <>
      <PageHead kicker="Profile" title="Account" dish={7} />
      {logout === "failed" && (
        <Notice tone="bad" role="alert">
          Couldn&apos;t log out. You&apos;re still signed in.
        </Notice>
      )}
      <p className="field-help py-3">{account.owner ? "App owner" : "Personal account"}</p>
      {account.allowance && <Allowance allowance={account.allowance} plans={account.plans} />}
      {account.logins.length > 0 && (
        <>
          <h2 className="section-head">Ways to sign in</h2>
          {connected.map(({ id, label }) => (
            <div key={id} className="row">
              <ProviderMark id={id} />
              <span className="main">{label}</span>
              <span className="text-[13px] text-[var(--green)]">✓ Connected</span>
            </div>
          ))}
          <div className="flex flex-col gap-3 py-3">
            {account.taken && (
              <Notice tone="bad" role="alert">
                That {account.taken} sign-in already opens another account. Your account hasn&apos;t changed.
              </Notice>
            )}
            {others.length > 0 && <ProviderButtons providers={others} verb="Connect" query="?link=1" />}
            <p className="field-help">Connected sign-ins open the same kitchen.</p>
          </div>
        </>
      )}
      <ActionBar>
        {onBack ? (
          <button type="button" className="link" onClick={onBack}>
            Profile
          </button>
        ) : (
          <span />
        )}
        <button type="button" className="link" disabled={logout === "busy"} onClick={() => void logOut()}>
          {logout === "failed" ? "Try logging out again" : "Log out"}
        </button>
      </ActionBar>
    </>
  );
}
