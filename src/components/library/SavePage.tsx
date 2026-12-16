"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { buttonClass } from "@/components/ui";
import { COURSE_LABELS, isExtraCourse, MEAL_TYPE_LABELS, type SavedCard, type SaveResult } from "@/lib/library/types";

/** What the save button sent, kept in this tab until it is saved. */
const DATA_KEY = "meal-planner:save";
/** How it ended, so reloading the page shows the same thing. */
const RESULT_KEY = "meal-planner:saved";

type Phase =
  | { kind: "working" }
  | { kind: "empty" }
  | { kind: "login" }
  | { kind: "result"; result: SaveResult }
  | { kind: "undone"; url: string }
  | { kind: "cancelled"; url: string }
  | { kind: "error"; message: string; retry: boolean };

function kept(key: string): unknown {
  try {
    return JSON.parse(sessionStorage.getItem(key) ?? "null");
  } catch {
    return null;
  }
}

/** Takes what came in the address out of it, and keeps it in this tab instead. */
function takeFragment(): void {
  const fragment = window.location.hash.slice(1);
  if (!fragment) return;
  history.replaceState(null, "", window.location.pathname);
  try {
    sessionStorage.setItem(DATA_KEY, JSON.stringify(JSON.parse(decodeURIComponent(fragment))));
  } catch {
    sessionStorage.setItem(DATA_KEY, JSON.stringify({ d: null }));
  }
  sessionStorage.removeItem(RESULT_KEY);
}

const forget = () => {
  sessionStorage.removeItem(DATA_KEY);
  sessionStorage.removeItem(RESULT_KEY);
};

/** Only ever a web address: it is shown as a link. */
const safeLink = (url: string) => (/^https?:\/\//i.test(url) ? url : "/");

function BackToRecipe({ url }: { url: string }) {
  return (
    <a href={safeLink(url)} rel="noopener noreferrer" className={`${buttonClass.secondary} inline-flex items-center justify-center`}>
      Back to the recipe
    </a>
  );
}

function summaryOf(card: SavedCard): string {
  const count = `${card.ingredients} ${card.ingredients === 1 ? "ingredient" : "ingredients"}`;
  if (isExtraCourse(card.course)) return `${count} · ${COURSE_LABELS[card.course]}`;
  const meals = card.mealTypes.map((type) => MEAL_TYPE_LABELS[type]);
  return `${count} · ${meals.length ? meals.join(", ") : "No meal type yet"}`;
}

export function SavePage() {
  const [phase, setPhase] = useState<Phase>({ kind: "working" });
  const [busy, setBusy] = useState(false);
  const started = useRef(false);
  const router = useRouter();

  const send = useCallback(async (confirmed: boolean) => {
    const data = kept(DATA_KEY) as { k?: unknown; d?: unknown } | null;
    if (!data) return setPhase({ kind: "empty" });
    setBusy(true);
    try {
      const response = await fetch("/api/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ k: typeof data.k === "string" ? data.k : null, d: data.d ?? null, confirmed }),
      });
      if (response.status === 401) {
        setPhase({ kind: "login" });
        router.replace("/login?next=%2Fsave");
        return;
      }
      const body = await response.json();
      if (!response.ok) {
        // Data the app refuses is dropped; anything else can be tried again.
        const refused = response.status === 400 || response.status === 413;
        if (refused) forget();
        return setPhase({ kind: "error", message: body.error ?? "Something went wrong.", retry: !refused });
      }
      const result = body as SaveResult;
      if (result.status !== "confirm") {
        sessionStorage.removeItem(DATA_KEY);
        sessionStorage.setItem(RESULT_KEY, JSON.stringify(result));
      }
      setPhase({ kind: "result", result });
    } catch {
      setPhase({ kind: "error", message: "Couldn't reach the app. Check your connection and try again.", retry: true });
    } finally {
      setBusy(false);
    }
  }, [router]);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    takeFragment();
    const before = kept(RESULT_KEY) as SaveResult | null;
    // Deferred a tick, so the first paint is the same on the server and here.
    queueMicrotask(() => {
      if (!kept(DATA_KEY) && before) setPhase({ kind: "result", result: before });
      else void send(false);
    });
  }, [send]);

  // The save button may be used again in a tab that is already open here.
  useEffect(() => {
    const onChange = () => {
      if (!window.location.hash) return;
      takeFragment();
      setPhase({ kind: "working" });
      void send(false);
    };
    window.addEventListener("hashchange", onChange);
    return () => window.removeEventListener("hashchange", onChange);
  }, [send]);

  async function undo(result: Extract<SaveResult, { status: "saved" | "filled" }>) {
    setBusy(true);
    try {
      const response = await fetch("/api/save/undo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result.status === "filled" ? { id: result.card.id, blank: result.blank } : { id: result.card.id }),
      });
      // Already gone is as good as undone.
      if (!response.ok && response.status !== 404) {
        const body = await response.json().catch(() => ({}));
        return setPhase({ kind: "error", message: body.error ?? "Couldn't undo that. Try again.", retry: false });
      }
      forget();
      setPhase({ kind: "undone", url: result.url });
    } catch {
      setPhase({ kind: "error", message: "Couldn't reach the app. Check your connection and try again.", retry: false });
    } finally {
      setBusy(false);
    }
  }

  function content() {
    switch (phase.kind) {
      case "working":
        return <p role="status" className="text-stone-600">Saving your recipe…</p>;
      case "login":
        return (
          <>
            <h1 className="text-2xl font-semibold">Log in to finish saving</h1>
            <a href="/login?next=%2Fsave" className={`${buttonClass.primary} inline-flex items-center justify-center`}>
              Log in
            </a>
          </>
        );
      case "empty":
        return (
          <>
            <h1 className="text-2xl font-semibold">Nothing to save</h1>
            <p className="text-stone-700">Open a recipe in your browser, then tap your save button.</p>
            <Link href="/library/save-button" className={`${buttonClass.secondary} inline-flex items-center justify-center`}>
              Set up the save button
            </Link>
          </>
        );
      case "error":
        return (
          <>
            <h1 className="text-2xl font-semibold">Not saved</h1>
            <p role="alert" className="text-red-700">{phase.message}</p>
            {phase.retry && (
              <button type="button" className={buttonClass.primary} disabled={busy} onClick={() => void send(false)}>
                Try again
              </button>
            )}
            <Link href="/library" className={`${buttonClass.secondary} inline-flex items-center justify-center`}>
              Go to your library
            </Link>
          </>
        );
      case "undone":
        return (
          <>
            <div role="status">
              <h1 className="text-2xl font-semibold">Save undone</h1>
            </div>
            <p className="text-stone-700">That recipe isn&apos;t in your library.</p>
            <BackToRecipe url={phase.url} />
          </>
        );
      case "cancelled":
        return (
          <>
            <div role="status">
              <h1 className="text-2xl font-semibold">Not saved</h1>
            </div>
            <BackToRecipe url={phase.url} />
          </>
        );
      case "result":
        return resultOf(phase.result);
    }
  }

  function resultOf(result: SaveResult) {
    switch (result.status) {
      case "confirm":
        return (
          <>
            <h1 className="text-2xl font-semibold">Save this recipe?</h1>
            <div className="flex flex-col gap-1 rounded-lg border border-stone-300 bg-white p-3 [overflow-wrap:anywhere]">
              <span className="font-semibold">{result.title}</span>
              <span className="text-sm text-stone-600">{new URL(result.url).hostname}</span>
            </div>
            <p className="text-stone-700">
              This didn&apos;t come with your save key. Save it only if you just tapped your save button. If you made a new
              save key, install the button again.
            </p>
            <button type="button" className={buttonClass.primary} disabled={busy} onClick={() => void send(true)}>
              Save
            </button>
            <button
              type="button"
              className={buttonClass.secondary}
              disabled={busy}
              onClick={() => {
                forget();
                setPhase({ kind: "cancelled", url: result.url });
              }}
            >
              Cancel
            </button>
          </>
        );
      case "nothing":
        return (
          <>
            <h1 className="text-2xl font-semibold">Nothing saved yet</h1>
            <p className="text-stone-700">
              The app couldn&apos;t find an ingredient list on that page. Select the ingredient list on the page, then tap the
              save button again.
            </p>
            <BackToRecipe url={result.url} />
          </>
        );
      case "already":
        return (
          <>
            <div role="status">
              <h1 className="text-2xl font-semibold">Already saved</h1>
            </div>
            <div className="flex flex-col gap-1 rounded-lg border border-stone-300 bg-white p-3 [overflow-wrap:anywhere]">
              <span className="font-semibold">{result.card.title}</span>
              <span className="text-sm text-stone-600">{summaryOf(result.card)}</span>
            </div>
            <Link href={`/library?card=${result.card.id}`} className={`${buttonClass.primary} inline-flex items-center justify-center`}>
              Open it in your library
            </Link>
            <BackToRecipe url={result.url} />
          </>
        );
      case "saved":
      case "filled":
        return (
          <>
            <div role="status">
              <h1 className="text-2xl font-semibold [overflow-wrap:anywhere]">Saved: {result.card.title}</h1>
            </div>
            <p className="text-stone-700">{summaryOf(result.card)}</p>
            {result.card.state === "unread" && (
              <p className="text-amber-900">
                It&apos;s saved with its ingredient lines, but the AI hasn&apos;t read them yet
                {result.card.problem ? `: ${result.card.problem}` : "."} Tap Read again on the card later.
              </p>
            )}
            {result.card.check && <p className="text-amber-900">It&apos;s on your Check these list, to say what kind of meal it is.</p>}
            <div className="grid grid-cols-2 gap-2">
              <button type="button" className={buttonClass.secondary} disabled={busy} onClick={() => void undo(result)}>
                Undo
              </button>
              <Link href={`/library?edit=${result.card.id}`} className={`${buttonClass.secondary} inline-flex items-center justify-center`}>
                Edit
              </Link>
            </div>
            <BackToRecipe url={result.url} />
          </>
        );
    }
  }

  return <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center gap-4 px-5 py-8">{content()}</main>;
}
