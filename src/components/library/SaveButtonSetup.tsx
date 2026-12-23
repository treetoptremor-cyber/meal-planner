"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { buttonClass, ConfirmButton, Notice, PageHead } from "@/components/ui";
import { ActionBar } from "@/components/shell/ActionBar";
import { Icon } from "@/components/shell/Icons";
import { RecordView } from "@/components/shell/Record";
import { useNotebook } from "@/components/shell/context";
import { bookmarklet, saveScript } from "@/lib/library/save-script";

const nothing = () => () => {};
/** The address this app is open at, which is where the button sends recipes. */
const useOrigin = () =>
  useSyncExternalStore(
    nothing,
    () => window.location.origin,
    () => "",
  );

function CopyButton({ label, text, onShow }: { label: string; text: string; onShow?: () => void }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const box = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    if (state === "failed") box.current?.select();
  }, [state]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      // Older browsers, or a page served without https: select it for copying by hand.
      setState("failed");
    }
  }
  return (
    <div className="flex flex-col gap-2">
      {state === "copied" && (
        <Notice tone="good" role="status">
          Copied.
        </Notice>
      )}
      {state === "failed" && <Notice tone="bad">Couldn&apos;t copy it for you. Copy the selected text below.</Notice>}
      {onShow && state !== "failed" ? (
        <button className="link self-start" type="button" onClick={onShow}>
          Show the script
        </button>
      ) : (
        <label className="field-label">
          Show the script
          <textarea
            ref={box}
            readOnly
            rows={5}
            aria-label={`${label}: the script`}
            value={text}
            onFocus={(event) => event.target.select()}
            className="min-h-11 w-full rounded-lg border border-stone-300 bg-stone-50 p-2 font-mono text-base"
          />
        </label>
      )}
      <button type="button" className={buttonClass.primary} onClick={() => void copy()}>
        {label}
      </button>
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
    <section className="flex flex-col gap-3">
      {title && <h2 className="section-head">{title}</h2>}
      {children}
    </section>
  );
}

const steps = "flex list-decimal flex-col gap-2 pl-5 text-stone-800";

export function SaveButtonSetup({ initialKey }: { initialKey: string }) {
  const origin = useOrigin();
  const notebook = useNotebook();
  const [selection, select] = useState<number>();
  const [script, showScript] = useState(false);
  const options = [
    ["iPhone and iPad", "As a Shortcut in Safari’s Share Sheet"],
    ["iPhone and iPad", "Or as a Safari bookmark"],
    ["Mac or PC", "Bookmarks bar"],
    ["Android Chrome", "Bookmark"],
    ["Save key", ""],
  ];
  const active = selection ?? (notebook?.spread ? 0 : undefined);
  const body = notebook?.[notebook.spread ? "right" : "left"].body;
  useEffect(() => {
    body?.scrollTo({ top: 0 });
  }, [active, body, script]);
  const [saving, setSaving] = useState(false);
  const [key, setKey] = useState(initialKey);
  const [problem, setProblem] = useState("");
  const [replaced, setReplaced] = useState(false);
  const mark = origin ? bookmarklet(origin, key) : "";
  const shortcut = origin ? saveScript(origin, key, "completion") : "";

  async function replace() {
    setSaving(true);
    setProblem("");
    setReplaced(false);
    try {
      const response = await fetch("/api/save-key", { method: "POST" });
      if (!response.ok) throw new Error();
      setKey((await response.json()).key);
      setReplaced(true);
    } catch {
      setProblem("Couldn't make a new key. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      {(notebook?.spread || active === undefined) && (
        <div className="record-view">
          <div className="flex flex-col gap-2">
            <PageHead kicker="Recipe library" title="Set up the save button" dish={4} />
            <p className="text-stone-600">
              It saves the recipe you&apos;re reading to your library, from your own browser, so it works on sites that block
              apps. It takes the ingredient list and a few details, never the cooking steps. If a page doesn&apos;t list its
              recipe, select the ingredients on the page first, then tap the button.
            </p>
          </div>

          {options.map(([title, subtitle], i) => (
            <button
              key={i}
              className="row"
              type="button"
              aria-expanded={active === i}
              onClick={() => {
                showScript(false);
                select(i);
              }}
            >
              <span className="main">
                {title}
                {subtitle && <small>{subtitle}</small>}
              </span>
              <Icon name="next" size={14} />
            </button>
          ))}
          <ActionBar>
            <Link href="/library" className="link">
              Back to Library
            </Link>
          </ActionBar>
        </div>
      )}
      {active !== undefined && (
        <RecordView open title={options[active][0]} heading={false}>
          <div className="record-view" key={active}>
            <PageHead kicker="Save button" title={options[active][0]} dish={active === 4 ? 5 : 4} />
            {script && active < 4 ? (
              <CopyButton
                label={
                  [
                    "Copy the Shortcut script",
                    "Copy the bookmark",
                    "Copy the bookmark for a computer",
                    "Copy the bookmark for Android",
                  ][active]
                }
                text={active === 0 ? shortcut : mark}
              />
            ) : (
              <>
                {active === 0 && (
                  <Section title={options[active][1]}>
                    <ol className={steps}>
                      <li>Tap Copy the Shortcut script below.</li>
                      <li>Open the Shortcuts app, tap +, and name the new shortcut Save recipe.</li>
                      <li>
                        Tap the info button (i) and turn on Show in Share Sheet. Set it to receive Safari web pages only.
                      </li>
                      <li>Add the action Run JavaScript on Web Page. Delete what is in it and paste the script.</li>
                      <li>Add the action Open URLs, and give it the JavaScript Result.</li>
                      <li>If iOS asks, allow it: Settings, Apps, Shortcuts, Advanced, Allow Running Scripts.</li>
                      <li>On a recipe in Safari, tap Share, then Save recipe.</li>
                    </ol>
                    {shortcut && (
                      <CopyButton label="Copy the Shortcut script" text={shortcut} onShow={() => showScript(true)} />
                    )}
                  </Section>
                )}
                {active === 1 && (
                  <Section title={options[active][1]}>
                    <ol className={steps}>
                      <li>Tap Copy the bookmark below.</li>
                      <li>In Safari, bookmark any page and name it Save recipe.</li>
                      <li>Open your bookmarks, tap Edit, tap Save recipe, and replace its address with what you copied.</li>
                      <li>On a recipe, open your bookmarks and tap Save recipe.</li>
                    </ol>
                    {mark && <CopyButton label="Copy the bookmark" text={mark} onShow={() => showScript(true)} />}
                  </Section>
                )}
                {active === 2 && (
                  <Section title={options[active][1]}>
                    <ol className={steps}>
                      <li>Show your bookmarks bar (Cmd+Shift+B on a Mac, Ctrl+Shift+B on a PC).</li>
                      <li>Drag this button onto the bar.</li>
                      <li>On a recipe, click Save recipe in the bar.</li>
                    </ol>
                    {mark && <DragButton href={mark} />}
                    {mark && (
                      <CopyButton label="Copy the bookmark for a computer" text={mark} onShow={() => showScript(true)} />
                    )}
                  </Section>
                )}
                {active === 3 && (
                  <Section title={options[active][1]}>
                    <ol className={steps}>
                      <li>Tap Copy the bookmark for Android below.</li>
                      <li>Bookmark any page (the star in Chrome&apos;s menu), then tap Edit.</li>
                      <li>Name it Save recipe, and replace its URL with what you copied.</li>
                      <li>On a recipe, tap the address bar, type Save recipe, and tap the bookmark with that name.</li>
                    </ol>
                    {mark && (
                      <CopyButton label="Copy the bookmark for Android" text={mark} onShow={() => showScript(true)} />
                    )}
                  </Section>
                )}
                {active === 4 && (
                  <Section title={options[active][1]}>
                    <p className="text-stone-700">
                      Your buttons carry a secret key, so other websites can&apos;t add recipes to your library. If you think
                      someone else has it, make a new one and install the button again.
                    </p>
                    <fieldset disabled={saving}>
                      <ConfirmButton
                        label="New save key"
                        confirm="Tap again for a new key"
                        onConfirm={() => void replace()}
                      />
                    </fieldset>
                    {saving && <p role="status">Making a new key…</p>}
                    {replaced && (
                      <Notice role="status" tone="good">
                        New key made. Install the button again on each device.
                      </Notice>
                    )}
                    {problem && <Notice tone="bad">{problem}</Notice>}
                  </Section>
                )}
              </>
            )}
            <ActionBar>
              <button type="button" className="link" onClick={() => (script ? showScript(false) : select(undefined))}>
                {script ? "Back" : "Set up the save button"}
              </button>
            </ActionBar>
          </div>
        </RecordView>
      )}
    </>
  );
}
