"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { buttonClass, ConfirmButton } from "@/components/ui";
import { bookmarklet, saveScript } from "@/lib/library/save-script";

const nothing = () => () => {};
/** The address this app is open at, which is where the button sends recipes. */
const useOrigin = () =>
  useSyncExternalStore(
    nothing,
    () => window.location.origin,
    () => "",
  );

function CopyButton({ label, text }: { label: string; text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const box = useRef<HTMLTextAreaElement>(null);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      // Older browsers, or a page served without https: select it for copying by hand.
      box.current?.select();
      setState("failed");
    }
  }
  return (
    <div className="flex flex-col gap-2">
      <button type="button" className={buttonClass.secondary} onClick={() => void copy()}>
        {label}
      </button>
      {state === "copied" && <p role="status" className="text-sm text-leaf-800">Copied.</p>}
      {state === "failed" && <p role="status" className="text-sm text-ochre-900">Couldn&apos;t copy it for you. Copy the selected text below.</p>}
      <details>
        <summary className="flex min-h-11 items-center text-sm text-stone-600">Show the script</summary>
        <textarea
          ref={box}
          readOnly
          rows={4}
          aria-label={`${label}: the script`}
          value={text}
          onFocus={(event) => event.target.select()}
          className="min-h-11 w-full rounded-lg border border-stone-300 bg-stone-50 p-2 font-mono text-base"
        />
      </details>
    </div>
  );
}

/** The bookmark itself, to drag to a bookmarks bar. React won't render a javascript: link, so its address is set here. */
function DragButton({ href }: { href: string }) {
  const link = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    link.current?.setAttribute("href", href);
  }, [href]);
  return (
    <a
      ref={link}
      className={`${buttonClass.primary} inline-flex items-center justify-center self-start`}
      onClick={(event) => event.preventDefault()}
      draggable
    >
      Save recipe
    </a>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 card p-4">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

const steps = "flex list-decimal flex-col gap-2 pl-5 text-stone-800";

export function SaveButtonSetup({ initialKey }: { initialKey: string }) {
  const origin = useOrigin();
  const [key, setKey] = useState(initialKey);
  const [problem, setProblem] = useState("");
  const [replaced, setReplaced] = useState(false);
  const mark = origin ? bookmarklet(origin, key) : "";
  const shortcut = origin ? saveScript(origin, key, "completion") : "";

  async function replace() {
    setProblem("");
    setReplaced(false);
    try {
      const response = await fetch("/api/save-key", { method: "POST" });
      if (!response.ok) throw new Error();
      setKey((await response.json()).key);
      setReplaced(true);
    } catch {
      setProblem("Couldn't make a new key. Check your connection and try again.");
    }
  }

  return (
    <div className="flex flex-col gap-4 pb-32">
      <div className="flex flex-col gap-2">
        <Link href="/library" className="inline-flex min-h-11 items-center self-start font-medium text-leaf-800 underline decoration-leaf-300 decoration-2 underline-offset-4 hover:decoration-leaf-600">
          Back to Library
        </Link>
        <h1 className="text-2xl font-semibold">Set up the save button</h1>
        <p className="text-stone-600">
          It saves the recipe you&apos;re reading to your library, from your own browser, so it works on sites that block
          apps. It takes the ingredient list and a few details, never the cooking steps. If a page doesn&apos;t list its
          recipe, select the ingredients on the page first, then tap the button.
        </p>
      </div>

      <Section title="iPhone and iPad">
        <p className="font-medium">As a Shortcut in Safari&apos;s Share Sheet</p>
        <ol className={steps}>
          <li>Tap Copy the Shortcut script below.</li>
          <li>Open the Shortcuts app, tap +, and name the new shortcut Save recipe.</li>
          <li>Tap the info button (i) and turn on Show in Share Sheet. Set it to receive Safari web pages only.</li>
          <li>Add the action Run JavaScript on Web Page. Delete what is in it and paste the script.</li>
          <li>Add the action Open URLs, and give it the JavaScript Result.</li>
          <li>If iOS asks, allow it: Settings, Apps, Shortcuts, Advanced, Allow Running Scripts.</li>
          <li>On a recipe in Safari, tap Share, then Save recipe.</li>
        </ol>
        {shortcut && <CopyButton label="Copy the Shortcut script" text={shortcut} />}
        <p className="font-medium">Or as a Safari bookmark</p>
        <ol className={steps}>
          <li>Tap Copy the bookmark below.</li>
          <li>In Safari, bookmark any page and name it Save recipe.</li>
          <li>Open your bookmarks, tap Edit, tap Save recipe, and replace its address with what you copied.</li>
          <li>On a recipe, open your bookmarks and tap Save recipe.</li>
        </ol>
        {mark && <CopyButton label="Copy the bookmark" text={mark} />}
      </Section>

      <Section title="Mac or PC">
        <ol className={steps}>
          <li>Show your bookmarks bar (Cmd+Shift+B on a Mac, Ctrl+Shift+B on a PC).</li>
          <li>Drag this button onto the bar.</li>
          <li>On a recipe, click Save recipe in the bar.</li>
        </ol>
        {mark && <DragButton href={mark} />}
        {mark && <CopyButton label="Copy the bookmark for a computer" text={mark} />}
      </Section>

      <Section title="Android Chrome">
        <ol className={steps}>
          <li>Tap Copy the bookmark for Android below.</li>
          <li>Bookmark any page (the star in Chrome&apos;s menu), then tap Edit.</li>
          <li>Name it Save recipe, and replace its URL with what you copied.</li>
          <li>On a recipe, tap the address bar, type Save recipe, and tap the bookmark with that name.</li>
        </ol>
        {mark && <CopyButton label="Copy the bookmark for Android" text={mark} />}
      </Section>

      <Section title="Save key">
        <p className="text-stone-700">
          Your buttons carry a secret key, so other websites can&apos;t add recipes to your library. If you think someone
          else has it, make a new one and install the button again.
        </p>
        <div>
          <ConfirmButton label="New save key" confirm="Tap again for a new key" onConfirm={() => void replace()} />
        </div>
        {replaced && <p role="status" className="text-leaf-800">New key made. Install the button again on each device.</p>}
        {problem && <p role="alert" className="text-madder-700">{problem}</p>}
      </Section>
    </div>
  );
}
