import { redirect } from "next/navigation";
import { hasSession } from "@/lib/auth/server";
import { authConfig, MIN_SECRET_LENGTH } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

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
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-6 px-5 py-8">
      <h1 className="text-2xl font-semibold">Weekly Meal Planner</h1>
      {!configured ? (
        <p role="alert" className="rounded-lg bg-amber-100 p-4 text-amber-950">
          Login isn&apos;t set up yet. Set APP_PASSWORD and a SESSION_SECRET of at least {MIN_SECRET_LENGTH} characters,
          then restart the app.
        </p>
      ) : (
        <form method="post" action="/api/auth/login" className="flex flex-col gap-4">
          {saving && (
            <>
              <p className="text-stone-700">Log in to finish saving your recipe.</p>
              <input type="hidden" name="next" value="/save" />
            </>
          )}
          <label className="flex flex-col gap-2 font-medium">
            Password
            <input
              type="password"
              name="password"
              required
              autoComplete="current-password"
              className="min-h-12 w-full rounded-lg border border-stone-300 bg-white px-3 text-base"
            />
          </label>
          {error && Object.hasOwn(PROBLEMS, error) && (
            <p role="alert" className="text-red-700">
              {PROBLEMS[error]}
            </p>
          )}
          <button type="submit" className="min-h-12 rounded-lg bg-emerald-700 px-4 font-semibold text-white">
            Log in
          </button>
        </form>
      )}
    </main>
  );
}
