"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ActionBar } from "@/components/shell/ActionBar";
import { Notice, buttonClass, Field, inputClass, Toggle, PageHead } from "@/components/ui";
import { chunksOf, linesOf } from "@/lib/library/import-file";
import type { ImportView } from "@/lib/library/types";

class RequestError extends Error {
  constructor(
    message: string,
    /** Worth sending again as it is: the server may not have had it. */
    readonly again: boolean,
  ) {
    super(message);
  }
}

const messageOf = (error: unknown) => (error instanceof Error ? error.message : "Something went wrong. Please try again.");

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;

function Counts({ view }: { view: ImportView }) {
  const rows = [
    ["New recipes", view.counts.new],
    ["Already in your library", view.counts.already],
    ["Filled in", view.counts.filled],
    ["Skipped", view.counts.skipped],
  ] as const;
  return (
    <dl className="grid grid-cols-[1fr_auto] gap-x-3 gap-y-1">
      {rows.map(([label, value]) => (
        <div key={label} className="contents">
          <dt>{label}</dt>
          <dd className="text-right font-medium">{value.toLocaleString("en-US")}</dd>
        </div>
      ))}
    </dl>
  );
}

function AiRead({
  view,
  paused,
  onPause,
  onReadAgain,
  disabled,
}: {
  view: ImportView;
  paused: boolean;
  onPause: (paused: boolean) => void;
  onReadAgain: () => void;
  disabled: boolean;
}) {
  const read = view.read;
  if (!read) return null;
  if (!read.total) return <p className="text-stone-600">Nothing new for the AI to read.</p>;
  return (
    <div className="flex flex-col gap-3">
      <p role="status">
        {read.done === read.total
          ? `The AI has read ${read.total === 1 ? "the recipe" : `all ${count(read.total, "recipe")}`}.`
          : `The AI has read ${read.done.toLocaleString("en-US")} of ${count(read.total, "recipe")}.`}
      </p>
      {read.waiting > 0 && (
        <>
          <progress className="h-2 w-full accent-emerald-700" aria-label="Recipes read" value={read.done + read.failed} max={read.total} />
          {read.mode === "batch" ? (
            <p className="text-sm text-stone-600">
              They went to the AI as one batch, which can take a while. You can leave this page: the Library shows them as
              they&apos;re ready.
            </p>
          ) : (
            <>
              <p className="text-sm text-stone-600">
                {paused ? "Reading is stopped. Nothing more is sent until you carry on." : "They're read a few at a time while this screen is open."}
              </p>
              {view.retryAfter !== undefined && !paused && (
                <p className="text-sm text-amber-800">That&apos;s a lot of AI requests at once. It carries on by itself in a few minutes.</p>
              )}
              <div>
                <button type="button" className={buttonClass.secondary} onClick={() => onPause(!paused)}>
                  {paused ? "Carry on reading" : "Stop reading"}
                </button>
              </div>
            </>
          )}
        </>
      )}
      {read.failed > 0 && read.waiting === 0 && (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-amber-900">
          <p>
            {count(read.failed, "recipe")} couldn&apos;t be read. {read.problem}
          </p>
          <button type="button" className={buttonClass.secondary} disabled={disabled} onClick={onReadAgain}>
            Read again
          </button>
        </div>
      )}
    </div>
  );
}

function Summary({ view }: { view: ImportView }) {
  return (
    <>
      <Counts view={view} />
      {view.counts.skipped > 0 && (
        <div>
          <a href={`/api/import/${view.id}/skipped`} download className={`${buttonClass.secondary} inline-flex items-center`}>
            Download the skipped lines
          </a>
        </div>
      )}
    </>
  );
}

export function ImportScreen({ initial }: { initial: ImportView[] }) {
  const router = useRouter();
  const [imports, setImports] = useState(initial);
  // An import whose recipes are still being read, or need another try, opens by itself.
  const [view, setView] = useState<ImportView | null>(
    () => initial.find((one) => one.finished && ((one.read?.waiting ?? 0) > 0 || (one.read?.failed ?? 0) > 0)) ?? null,
  );
  const [file, setFile] = useState<File | null>(null);
  const [bringBack, setBringBack] = useState(false);
  const [sending, setSending] = useState<{ done: number; of: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [paused, setPaused] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [tick, setTick] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: body === undefined ? undefined : { "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      throw new RequestError("Couldn't reach the app. Check your connection and try again.", true);
    }
    if (response.status === 401) router.push("/login");
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) throw new RequestError(data?.error ?? "Something went wrong. Please try again.", response.status >= 500);
    return data as T;
  }

  /** A step of the upload, tried again if the connection drops. Each step is safe to repeat. */
  async function send(method: string, url: string, body?: unknown): Promise<ImportView> {
    for (let attempt = 1; ; attempt++) {
      try {
        return (await call<{ import: ImportView }>(method, url, body)).import;
      } catch (error) {
        if (attempt >= 3 || !(error instanceof RequestError) || !error.again) throw error;
        await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
      }
    }
  }

  function show(next: ImportView) {
    setView(next);
    setImports((all) => [next, ...all.filter((one) => one.id !== next.id)].sort((a, b) => b.id - a.id));
  }

  // The list as the server has it now: going Back can show a page kept from earlier.
  useEffect(() => {
    call<{ imports: ImportView[] }>("GET", "/api/import")
      .then((answer) => setImports(answer.imports))
      .catch(() => {})
      .finally(() => setReady(true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Moves the AI read along while this screen is open: a batch is looked at, ordinary calls are made.
  const waiting = view?.finished ? (view.read?.waiting ?? 0) : 0;
  useEffect(() => {
    if (!view || !waiting || sending || busy || (paused && view.read?.mode === "calls")) return;
    let current = true;
    const delay = view.retryAfter ? Math.min(view.retryAfter, 120) * 1000 : view.read?.mode === "batch" ? (tick ? 4000 : 800) : tick ? 250 : 50;
    const timer = setTimeout(() => {
      call<{ import: ImportView }>("POST", `/api/import/${view.id}/run`, {})
        .then((answer) => {
          if (!current) return;
          show(answer.import);
          setTick((n) => n + 1);
        })
        .catch((problem) => {
          if (!current) return;
          setError(messageOf(problem));
          timeoutRetry();
        });
    }, delay);
    let again: ReturnType<typeof setTimeout> | undefined;
    function timeoutRetry() {
      again = setTimeout(() => setTick((n) => n + 1), 15_000);
    }
    return () => {
      current = false;
      clearTimeout(timer);
      clearTimeout(again);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view?.id, waiting, sending, busy, paused, tick]);

  async function start() {
    if (!file) return;
    setError(null);
    setView(null);
    setPaused(false);
    let lines;
    try {
      lines = linesOf(await file.text());
    } catch {
      return setError("That file couldn't be opened. Choose it again.");
    }
    if (!lines.length) return setError("That file has no recipes in it.");
    setSending({ done: 0, of: lines.length });
    try {
      let current = await send("POST", "/api/import", { fileName: file.name.slice(0, 300), bringBack });
      let done = 0;
      for (const [chunk, part] of chunksOf(lines).entries()) {
        current = await send("POST", `/api/import/${current.id}/lines`, { chunk, lines: part });
        done += part.length;
        setSending({ done, of: lines.length });
      }
      show(await send("POST", `/api/import/${current.id}/finish`));
      setFile(null);
      if (input.current) input.current.value = "";
    } catch (problem) {
      setError(`${messageOf(problem)} Nothing is lost: import the same file again to finish.`);
    } finally {
      setSending(null);
    }
  }

  async function readAgain(id: number) {
    setError(null);
    setBusy(true);
    setPaused(false);
    try {
      show(await send("POST", `/api/import/${id}/read-again`));
    } catch (problem) {
      setError(messageOf(problem));
    } finally {
      setBusy(false);
    }
  }

  const earlier = imports.filter((one) => one.id !== view?.id);
  return (
    <div className="flex flex-col gap-6 pb-16">
      <div className="flex flex-col gap-2">
        <ActionBar>
          <Link href="/library" className="inline-flex min-h-11 items-center font-medium text-emerald-800 underline">
            Back to the Library
          </Link>
        </ActionBar>
        <PageHead kicker="Recipe library" title="Import a file" dish={5} />
        <p className="text-stone-600">
          A file of recipes you&apos;ve collected: one recipe per line (JSON Lines), or a JSON list. Each needs a link and a title,
          and can have its ingredients, times, yield, category, cuisine, keywords and author. Cooking steps are never kept, and no
          page is opened.
        </p>
      </div>

      <div className="flex flex-col gap-3">
        <Field label="Recipe file">
          <input
            ref={input}
            className={`${inputClass} py-2`}
            type="file"
            accept=".jsonl,.ndjson,.json,.txt,application/json,application/x-ndjson,text/plain"
            disabled={!ready || sending !== null}
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
        </Field>
        <div className="flex flex-col gap-1">
          <div className="flex">
            <Toggle pressed={bringBack} disabled={sending !== null} onClick={() => setBringBack(!bringBack)}>
              Bring back recipes I deleted
            </Toggle>
          </div>
          <p className="text-sm text-stone-600">
            You can import the same file again as it grows. Recipes you already have, and ones you edited, stay as they are.
          </p>
        </div>
        <button type="button" className={buttonClass.primary} disabled={!ready || !file || sending !== null || busy} onClick={() => void start()}>
          Import
        </button>
        {sending && (
          <div className="flex flex-col gap-2">
            <p role="status">
              {sending.done < sending.of ? `Sending the file: ${sending.done.toLocaleString("en-US")} of ${count(sending.of, "line")}.` : "Handing the new recipes to the AI…"}
            </p>
            <progress className="h-2 w-full accent-emerald-700" aria-label="Upload" value={sending.done} max={sending.of} />
            <p className="text-sm text-stone-600">Keep this page open until it&apos;s done.</p>
          </div>
        )}
        {error && (
          <Notice tone="bad">{error}</Notice>
        )}
      </div>

      {view?.finished && (
        <section aria-label="This import" className="flex flex-col gap-3 rounded-lg border border-stone-300 bg-white p-3 [overflow-wrap:anywhere]">
          <h2 className="font-semibold">{view.fileName}</h2>
          <Summary view={view} />
          <AiRead view={view} paused={paused} onPause={setPaused} onReadAgain={() => void readAgain(view.id)} disabled={busy} />
        </section>
      )}

      {earlier.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="font-semibold">Earlier imports</h2>
          <ul aria-label="Earlier imports" className="flex flex-col gap-2">
            {earlier.map((one) => (
              <li key={one.id} className="flex min-w-0 items-center justify-between gap-3 rounded-lg border border-stone-200 bg-white p-2 [overflow-wrap:anywhere]">
                <div className="flex min-w-0 flex-col">
                  <span className="font-medium">{one.fileName}</span>
                  <span className="text-sm text-stone-600">
                    {one.finished
                      ? `${count(one.counts.new, "new recipe")}${one.counts.skipped ? `, ${one.counts.skipped} skipped` : ""}${one.read?.waiting ? `, ${one.read.waiting} waiting to be read` : ""}${one.read?.failed ? `, ${one.read.failed} couldn't be read` : ""}`
                      : "Didn't finish uploading. Import the same file again to finish."}
                  </span>
                </div>
                {one.finished && (
                  <button
                    type="button"
                    className={buttonClass.secondary}
                    disabled={sending !== null}
                    onClick={() => {
                      setError(null);
                      setPaused(false);
                      setTick(0);
                      setView(one);
                    }}
                  >
                    Show
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
