import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { buttonClass, inputClass } from "@/components/classes";
import { ForgetOffline } from "@/components/offline/ForgetOffline";
import { EntryPage } from "@/components/shell/EntryPage";
import { ProviderButtons } from "@/components/shell/ProviderButtons";
import { Field, Notice } from "@/components/ui";
import { availableProviders } from "@/lib/auth/oauth";
import { hasSession } from "@/lib/auth/server";
import { authConfig, MIN_SECRET_LENGTH } from "@/lib/auth/session";
import { testSignInEnabled } from "@/lib/auth/test-sign-in";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Log in" };

const SIGN_IN_PROBLEMS: Record<string, string> = {
  oauth: "Sign-in didn't finish. Choose a sign-in method to try again.",
  provider: "That sign-in method isn't available here.",
  closed: "New accounts are closed. If you already have an account, use the method you signed up with.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  // A recipe waiting to be saved is finished after signing in.
  const saving = next === "/save";
  if (await hasSession()) redirect(saving ? "/save" : "/");
  const providers = availableProviders();
  const testing = testSignInEnabled();
  // With either missing there is no way in for anyone, the owner included.
  const missing = [
    ...(authConfig() ? [] : [`a SESSION_SECRET of at least ${MIN_SECRET_LENGTH} characters`]),
    ...(providers.length || testing ? [] : ["the settings for Google or Apple"]),
  ];
  const problem = error && Object.hasOwn(SIGN_IN_PROBLEMS, error) ? SIGN_IN_PROBLEMS[error] : null;

  return (
    <EntryPage>
      <ForgetOffline />
      <div>
        <h1 className="wordmark !min-h-0 !text-[36px] !text-left justify-start">Déjeuner</h1>
        <h2 className="mt-3 text-[22px]">{saving ? "Sign in to save your recipe" : "Sign in"}</h2>
      </div>
      {missing.length > 0 ? (
        <Notice tone="bad" role="alert">
          Sign-in isn&apos;t set up yet. Add {missing.join(" and ")}, then restart the app.
        </Notice>
      ) : (
        <>
          {saving && <p>We&apos;ll take you back to the recipe after you sign in.</p>}
          {problem && (
            <Notice tone="bad" role="alert">
              {problem}
              {error === "provider" && providers.length > 0 && " Try another one below."}
            </Notice>
          )}
          {providers.length > 0 && (
            <>
              <ProviderButtons providers={providers} verb="Continue with" query={saving ? "?next=%2Fsave" : ""} />
              <p className="field-help">Returning to your kitchen? Use the same sign-in method as last time.</p>
            </>
          )}
          {testing && (
            // Stands in for Google when the app runs against mocks.
            <form method="post" action="/api/auth/test" className="flex flex-col gap-3 border-t border-[var(--rule)] pt-4">
              {saving && <input type="hidden" name="next" value="/save" />}
              <Field label="Email" hint="Test sign-in, for local testing only.">
                <input type="email" name="email" required autoComplete="off" className={inputClass} />
              </Field>
              <div className="flex justify-center">
                <button type="submit" className={buttonClass.secondary}>
                  Sign in for testing
                </button>
              </div>
            </form>
          )}
        </>
      )}
    </EntryPage>
  );
}
