import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { buttonClass, inputClass } from "@/components/classes";
import { EntryPage } from "@/components/shell/EntryPage";
import { LoginForm } from "@/components/shell/LoginForm";
import { ProviderButtons } from "@/components/shell/ProviderButtons";
import { Field, Notice } from "@/components/ui";
import { availableProviders } from "@/lib/auth/oauth";
import { hasSession } from "@/lib/auth/server";
import { authConfig, MIN_SECRET_LENGTH } from "@/lib/auth/session";
import { testSignInEnabled } from "@/lib/auth/test-sign-in";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Log in" };

/** What went wrong with Google or Apple. The password form has its own messages. */
const SIGN_IN_PROBLEMS: Record<string, string> = {
  oauth: "Sign-in didn't finish. Choose a sign-in method to try again.",
  provider: "That sign-in method isn't available here.",
  closed: "New accounts are closed. If you already have an account, use the method you signed up with.",
};

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; next?: string; owner?: string }>;
}) {
  const { error, next, owner } = await searchParams;
  // A recipe waiting to be saved is finished after logging in.
  const saving = next === "/save";
  if (await hasSession()) redirect(saving ? "/save" : "/");
  const configured = authConfig() !== null;
  const providers = availableProviders();
  const problem = error && Object.hasOwn(SIGN_IN_PROBLEMS, error) ? SIGN_IN_PROBLEMS[error] : null;
  // Only the owner has a password, so its form is a page of its own once there is another way in.
  // Its errors come back here without saying whose page they belong to.
  const withPassword = !providers.length || owner !== undefined || (!!error && !problem);
  const other = new URLSearchParams({ ...(withPassword ? {} : { owner: "1" }), ...(saving && { next: "/save" }) }).toString();

  return (
    <EntryPage>
      <div>
        <h1 className="wordmark !min-h-0 !text-[36px] !text-left justify-start">Déjeuner</h1>
        <h2 className="mt-3 text-[22px]">
          {withPassword ? "Weekly Meal Planner" : saving ? "Sign in to save your recipe" : "Sign in"}
        </h2>
      </div>
      {!configured ? (
        <Notice tone="bad" role="alert">
          Login isn&apos;t set up yet. Set APP_PASSWORD and a SESSION_SECRET of at least {MIN_SECRET_LENGTH} characters, then
          restart the app.
        </Notice>
      ) : (
        <>
          {!withPassword && saving && <p>We&apos;ll take you back to the recipe after you sign in.</p>}
          {problem && (
            <Notice tone="bad" role="alert">
              {problem}
              {error === "provider" && providers.length > 0 && " Try another one below."}
            </Notice>
          )}
          {withPassword ? (
            <LoginForm problem={problem ? null : (error ?? null)} saving={saving} />
          ) : (
            <>
              <ProviderButtons providers={providers} verb="Continue with" query={saving ? "?next=%2Fsave" : ""} />
              <p className="field-help">Returning to your kitchen? Use the same sign-in method as last time.</p>
            </>
          )}
          {providers.length > 0 && (
            <Link href={`/login${other && `?${other}`}`} className="link self-start">
              {withPassword ? `Sign in with ${providers.map(({ label }) => label).join(" or ")}` : "Log in as the owner"}
            </Link>
          )}
          {testSignInEnabled() && (
            // Stands in for Google when the app runs against mocks.
            <form method="post" action="/api/auth/test" className="flex flex-col gap-3 border-t border-[var(--rule)] pt-4">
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
