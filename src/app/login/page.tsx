import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EntryPage } from "@/components/shell/EntryPage";
import { buttonClass, inputClass } from "@/components/classes";
import { Field, Notice } from "@/components/ui";
import { hasSession } from "@/lib/auth/server";
import { authConfig, MIN_SECRET_LENGTH } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Log in" };

const PROBLEMS: Record<string, string> = {
  password: "That password isn't right. Try again.",
  wait: "Too many tries. Wait 15 minutes, then try again. If it still says this, try again in an hour.",
  unavailable: "The app can't check your password right now. Try again in a moment.",
};

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string; next?: string }> }) {
  const { error, next } = await searchParams;
  // A recipe waiting to be saved is finished after logging in.
  const saving = next === "/save";
  if (await hasSession()) redirect(saving ? "/save" : "/");
  const configured = authConfig() !== null;

  return (
    <EntryPage>
      <div>
        <h1 className="wordmark !min-h-0 !text-[36px] !text-left justify-start">Déjeuner</h1>
        <h2 className="mt-3 text-[22px]">Weekly Meal Planner</h2>
      </div>
      {!configured ? (
        <Notice tone="warning" role="alert">
          Login isn&apos;t set up yet. Set APP_PASSWORD and a SESSION_SECRET of at least {MIN_SECRET_LENGTH} characters, then
          restart the app.
        </Notice>
      ) : (
        <form method="post" action="/api/auth/login" className="flex flex-col gap-4">
          {saving && (
            <>
              <p className="text-stone-700">Log in to finish saving your recipe.</p>
              <input type="hidden" name="next" value="/save" />
            </>
          )}
          <Field label="Password">
            <input type="password" name="password" required autoComplete="current-password" className={inputClass} />
          </Field>
          {error && Object.hasOwn(PROBLEMS, error) && <Notice tone="bad" role="alert">{PROBLEMS[error]}</Notice>}
          <div className="flex justify-center">
            <button type="submit" className={buttonClass.primary}>
              Log in
            </button>
          </div>
        </form>
      )}
    </EntryPage>
  );
}
