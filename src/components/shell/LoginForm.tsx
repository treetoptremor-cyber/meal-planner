"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { buttonClass, inputClass } from "@/components/classes";
import { Field, Notice } from "@/components/ui";

const PROBLEMS: Record<string, string> = {
  password: "That password isn't right. Try again.",
  wait: "Too many tries. Wait 15 minutes, then try again. If it still says this, try again in an hour.",
  unavailable: "The app can't check your password right now. Try again in a moment.",
};

/**
 * The password form. It works as a plain form post too; with scripts it sends the same request in
 * place so a connection or server failure can say "Login unavailable". A wrong password puts focus
 * back in Password.
 */
export function LoginForm({ problem, saving }: { problem: string | null; saving: boolean }) {
  const password = useRef<HTMLInputElement>(null);
  const [offline, setOffline] = useState(false);
  const [sending, setSending] = useState(false);
  const shown = offline ? "unavailable" : problem;

  useEffect(() => {
    if (shown) password.current?.focus();
  }, [shown]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (sending) return;
    setSending(true);
    setOffline(false);
    const form = event.currentTarget;
    try {
      const response = await fetch(form.action, { method: "POST", body: new URLSearchParams(new FormData(form) as unknown as Record<string, string>) });
      // Only a redirect to a page says where to go. Anything else is an error, and its address is
      // this endpoint, which has no page to show.
      if (response.redirected && !new URL(response.url).pathname.startsWith("/api/")) {
        return window.location.assign(response.url);
      }
    } catch {
      // Told below, as any other failure.
    }
    setOffline(true);
    setSending(false);
    password.current?.focus();
  }

  return (
    <form method="post" action="/api/auth/login" className="flex flex-col gap-4" onSubmit={submit}>
      {saving && (
        <>
          <p className="text-stone-700">Log in to finish saving your recipe.</p>
          <input type="hidden" name="next" value="/save" />
        </>
      )}
      <Field label="Password">
        <input ref={password} type="password" name="password" required autoComplete="current-password" className={inputClass} />
      </Field>
      {shown && Object.hasOwn(PROBLEMS, shown) && (
        <Notice tone="bad" role="alert">
          {PROBLEMS[shown]}
        </Notice>
      )}
      <div className="flex justify-center">
        <button type="submit" className={buttonClass.primary} disabled={sending}>
          Log in
        </button>
      </div>
    </form>
  );
}
