import { redirect } from "next/navigation";
import { StillLife, SunMark } from "@/components/art";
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
      <div className="flex flex-col gap-1">
        <SunMark className="size-10" />
        <h1 className="text-[2.1rem] leading-tight font-semibold">Weekly Meal Planner</h1>
        <p className="font-display text-lg text-stone-600 italic [font-variation-settings:'SOFT'_100]">
          Plan the week from what you have.
        </p>
      </div>
      <StillLife className="-mx-2 w-[calc(100%+1rem)] max-w-none" />
      {!configured ? (
        <p role="alert" className="wash-ochre p-4 text-ochre-950">
          Login isn&apos;t set up yet. Set APP_PASSWORD and a SESSION_SECRET of at least {MIN_SECRET_LENGTH} characters,
          then restart the app.
        </p>
      ) : (
        <form method="post" action="/api/auth/login" className="card flex flex-col gap-4 p-5">
          {saving && (
            <>
              <p className="text-stone-700">Log in to finish saving your recipe.</p>
              <input type="hidden" name="next" value="/save" />
            </>
          )}
          <label className="flex flex-col gap-2 font-medium text-stone-800">
            Password
            <input
              type="password"
              name="password"
              required
              autoComplete="current-password"
              className="min-h-12 w-full rounded-lg border border-stone-300 bg-stone-50 px-3 text-base shadow-[inset_0_1px_2px_rgb(70_52_30/0.06)] focus:border-sky-500 focus:bg-white focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-sky-300"
            />
          </label>
          {error && Object.hasOwn(PROBLEMS, error) && (
            <p role="alert" className="text-madder-700">
              {PROBLEMS[error]}
            </p>
          )}
          <button type="submit" className="paint-leaf min-h-12 px-5 font-semibold tracking-wide">
            Log in
          </button>
        </form>
      )}
    </main>
  );
}
