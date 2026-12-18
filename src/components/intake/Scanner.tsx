"use client";

import { readNumber } from "@/lib/number-input";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { buttonClass, Field, inputClass } from "@/components/ui";
import type { useServerState } from "@/components/useServerState";
import { expandUpcE, readGtin } from "@/lib/intake/gtin";
import type { DiaryState, ProductView } from "@/lib/intake/types";
import { UsdaNote } from "@/components/nutrition/UsdaNote";
import { describePer100g } from "@/lib/nutrition/macros";

type Store = Omit<ReturnType<typeof useServerState<DiaryState | null>>, "value">;

/** The back camera, read until it sees a food barcode. Closes the camera when it goes away. */
function Camera({ onCode }: { onCode: (code: string) => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const found = useRef(onCode);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    found.current = onCode;
  });

  useEffect(() => {
    let over = false;
    let stop = () => {};
    async function start() {
      if (!navigator.mediaDevices?.getUserMedia) {
        return setProblem("The camera isn't available here. Type the number under the barcode instead.");
      }
      try {
        // Loaded only when someone scans. iPhone Safari has no barcode reading of its own.
        const [{ BrowserMultiFormatOneDReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import("@zxing/browser"),
          import("@zxing/library"),
        ]);
        if (over) return;
        const { UPC_A, UPC_E, EAN_13, EAN_8 } = BarcodeFormat;
        const reader = new BrowserMultiFormatOneDReader(
          new Map<number, unknown>([
            [DecodeHintType.POSSIBLE_FORMATS, [UPC_A, UPC_E, EAN_13, EAN_8]],
            [DecodeHintType.TRY_HARDER, true],
          ]) as ConstructorParameters<typeof BrowserMultiFormatOneDReader>[0],
        );
        const controls = await reader.decodeFromConstraints(
          { video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } } },
          video.current!,
          (result) => {
            if (!result || over) return;
            const text = result.getBarcodeFormat() === UPC_E ? expandUpcE(result.getText()) : result.getText();
            const code = readGtin(text);
            if (!code) return;
            over = true;
            stop();
            found.current(code);
          },
        );
        stop = () => controls.stop();
        // Closed while the camera was starting.
        if (over) stop();
      } catch (error) {
        if (over) return;
        setProblem(
          error instanceof DOMException && error.name === "NotAllowedError"
            ? "Camera access is off for this site. Allow it in your browser, or type the number."
            : "Couldn't start the camera. Type the number under the barcode instead.",
        );
      }
    }
    void start();
    return () => {
      over = true;
      stop();
    };
  }, []);

  return problem ? (
    <p role="status" className="text-sm text-amber-900">
      {problem}
    </p>
  ) : (
    <div className="flex flex-col gap-1">
      <video ref={video} className="aspect-[4/3] w-full rounded-lg bg-stone-900 object-cover" muted playsInline aria-label="Camera" />
      <p className="text-sm text-stone-600">Point the camera at the barcode.</p>
    </div>
  );
}

const BY_WEIGHT = "grams";

/** How much of the product was eaten: in its own measures, or in grams. */
function Amount({ store, product, person, date, onDone }: { store: Store; product: ProductView; person: number; date: string; onDone: () => void }) {
  const [measure, setMeasure] = useState(product.portions.length ? "0" : BY_WEIGHT);
  const [count, setCount] = useState(product.portions.length ? "1" : "100");
  const portion = measure === BY_WEIGHT ? null : product.portions[Number(measure)];
  const counted = readNumber(count, { what: "how much you had" });
  const grams = "value" in counted ? Math.round(counted.value * (portion?.grams ?? 1) * 10) / 10 : NaN;
  const valid = grams > 0 && grams <= 5000;

  function add(event: FormEvent) {
    event.preventDefault();
    if (!valid) return store.setFailure({ message: "Enter how much you had, up to 5,000 g." });
    void store.send("POST", "/api/intake/barcode", { person, date, code: product.code, grams }, "Adding…", onDone);
  }

  return (
    <form className="flex flex-col gap-3" onSubmit={add} noValidate>
      <div>
        <p className="font-semibold [overflow-wrap:anywhere]">{product.title}</p>
        <div className="flex items-center">
          <p className="min-w-0 text-sm text-stone-600">Per 100 g: {describePer100g(product.per100g)}</p>
          <UsdaNote kind="label" />
        </div>
      </div>
      {product.portions.length > 0 && (
        <Field label="Measure">
          <select
            className={inputClass}
            value={measure}
            onChange={(event) => {
              setMeasure(event.target.value);
              setCount(event.target.value === BY_WEIGHT ? String(grams || 100) : "1");
            }}
          >
            {product.portions.map((option, index) => (
              <option key={index} value={index}>
                {option.label} ({Math.round(option.grams * 10) / 10} g)
              </option>
            ))}
            <option value={BY_WEIGHT}>Grams</option>
          </select>
        </Field>
      )}
      <Field label={portion ? "How many" : "Grams"}>
        <input className={inputClass} inputMode="decimal" value={count} onChange={(event) => setCount(event.target.value)} />
      </Field>
      {valid && (
        <p className="text-sm text-stone-600" data-testid="scan-amount">
          {grams} g
          {product.per100g.kcal !== null && ` · ${Math.round((product.per100g.kcal * grams) / 100)} kcal`}
        </p>
      )}
      <button type="submit" className={buttonClass.primary} disabled={store.disabled}>
        Add to notes
      </button>
    </form>
  );
}

export function Scanner({ store, person, date }: { store: Store; person: number; date: string }) {
  const [open, setOpen] = useState(false);
  const [camera, setCamera] = useState(false);
  const [typed, setTyped] = useState("");
  const [product, setProduct] = useState<ProductView | null>(null);

  function lookUp(code: string) {
    setCamera(false);
    setTyped(code);
    void store.run("Looking up the barcode…", async () => {
      const answer = await store.request<{ product: ProductView }>("POST", "/api/intake/barcode/lookup", { code });
      setProduct(answer.product);
    });
  }

  function close() {
    setOpen(false);
    setCamera(false);
    setTyped("");
    setProduct(null);
    store.setFailure(null);
  }

  if (!open) {
    return (
      <button
        type="button"
        className={buttonClass.secondary}
        disabled={store.disabled}
        onClick={() => {
          setOpen(true);
          setCamera(true);
        }}
      >
        Scan a barcode
      </button>
    );
  }
  return (
    <section aria-labelledby="scan-heading" className="flex flex-col gap-3 rounded-lg border border-stone-300 bg-white p-3">
      <div className="flex items-center justify-between gap-2">
        <h2 id="scan-heading" className="text-lg font-semibold">
          Scan a barcode
        </h2>
        <button type="button" className={buttonClass.secondary} onClick={close}>
          Cancel
        </button>
      </div>
      {product ? (
        <>
          <Amount store={store} product={product} person={person} date={date} onDone={close} />
          <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={() => setProduct(null)}>
            Not this one
          </button>
        </>
      ) : (
        <>
          {camera ? (
            <Camera onCode={lookUp} />
          ) : (
            <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={() => setCamera(true)}>
              Use the camera
            </button>
          )}
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              if (typed.trim()) lookUp(typed);
            }}
          >
            <Field label="Or type the number under it">
              <input className={inputClass} inputMode="numeric" value={typed} maxLength={32} onChange={(event) => setTyped(event.target.value)} />
            </Field>
            <button type="submit" className={buttonClass.secondary} disabled={store.disabled || !typed.trim()}>
              Look up
            </button>
          </form>
        </>
      )}
    </section>
  );
}
