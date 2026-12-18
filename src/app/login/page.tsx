import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { EntryPage } from "@/components/shell/EntryPage";
import { LoginForm } from "@/components/shell/LoginForm";
import { Notice } from "@/components/ui";
import { hasSession } from "@/lib/auth/server";
import { authConfig, MIN_SECRET_LENGTH } from "@/lib/auth/session";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Log in" };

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
        <Notice tone="bad" role="alert">
          Login isn&apos;t set up yet. Set APP_PASSWORD and a SESSION_SECRET of at least {MIN_SECRET_LENGTH} characters, then
          restart the app.
        </Notice>
      ) : (
        <LoginForm problem={error ?? null} saving={saving} />
      )}
    </EntryPage>
  );
}
