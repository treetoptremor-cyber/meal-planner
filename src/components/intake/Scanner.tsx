"use client";

import { readNumber } from "@/lib/number-input";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Status } from "@/components/Status";
import { ActionBar } from "@/components/shell/ActionBar";
import { buttonClass, Field, inputClass, focusFirstInvalid, Notice, PageHead, Toggle } from "@/components/ui";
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
        // Own the stream so a late permission response, navigation away or a failed
        // decoder can never leave the camera running or detach the visible preview.
        const preview = video.current;
        if (!preview) return;
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } },
        });
        const release = () => {
          for (const track of stream.getTracks()) track.stop();
          if (preview.srcObject === stream) preview.srcObject = null;
        };
        stop = release;
        if (over) return release();
        preview.srcObject = stream;
        await preview.play();
        if (over) return;
        const controls = reader.scan(preview, (result) => {
          if (!result || over) return;
          const text = result.getBarcodeFormat() === UPC_E ? expandUpcE(result.getText()) : result.getText();
          const code = readGtin(text);
          if (!code) return;
          over = true;
          stop();
          found.current(code);
        });
        stop = () => {
          controls.stop();
          release();
        };
        // Closed while the camera was starting.
        if (over) stop();
      } catch (error) {
        stop();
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
    <Notice tone="bad">{problem}</Notice>
  ) : (
    <div className="flex flex-col gap-1">
      <video
        autoPlay
        ref={video}
        className="aspect-[4/3] w-full rounded-lg bg-stone-900 object-cover"
        muted
        playsInline
        aria-label="Camera"
      />
      <p className="text-sm text-stone-600">Point the camera at the barcode.</p>
    </div>
  );
}

const BY_WEIGHT = "grams";

/** How much of the product was eaten: in its own measures, or in grams. */
function Amount({
  store,
  product,
  person,
  date,
  onDone,
}: {
  store: Store;
  product: ProductView;
  person: number;
  date: string;
  onDone: () => void;
}) {
  const [measure, setMeasure] = useState(product.portions.length ? "0" : BY_WEIGHT);
  const [count, setCount] = useState(product.portions.length ? "1" : "100");
  const portion = measure === BY_WEIGHT ? null : product.portions[Number(measure)];
  const [error, setError] = useState<string>();
  const counted = readNumber(count, { what: "how much you had" });
  const grams = "value" in counted ? Math.round(counted.value * (portion?.grams ?? 1) * 10) / 10 : NaN;
  const valid = grams > 0 && grams <= 5000;

  function add(event: FormEvent) {
    event.preventDefault();
    if (!valid) {
      setError("error" in counted ? counted.error : "Enter an amount from 0.1 to 5,000 g.");
      requestAnimationFrame(() => focusFirstInvalid(document));
      return;
    }
    void store.send("POST", "/api/intake/barcode", { person, date, code: product.code, grams }, "Adding…", onDone);
  }

  return (
    <form id="barcode-amount" className="flex flex-col gap-3" onSubmit={add} noValidate>
      <div>
        <p className="font-semibold [overflow-wrap:anywhere]">{product.title}</p>
        <div className="flex items-center">
          <p className="min-w-0 text-sm text-stone-600">Per 100 g: {describePer100g(product.per100g)}</p>
          <UsdaNote kind="label" />
        </div>
      </div>
      {product.portions.length > 0 && (
        <fieldset disabled={store.disabled}>
          <legend className="section-head">Measure</legend>
          <div className="flex flex-wrap gap-2">
            {product.portions.map((option, index) => (
              <Toggle
                key={index}
                pressed={measure === String(index)}
                onClick={() => {
                  setMeasure(String(index));
                  setCount("1");
                  setError(undefined);
                }}
              >
                {option.label} ({Math.round(option.grams * 10) / 10} g)
              </Toggle>
            ))}
            <Toggle
              pressed={!portion}
              onClick={() => {
                setMeasure(BY_WEIGHT);
                if (valid) setCount(String(grams));
                setError(undefined);
              }}
            >
              Grams
            </Toggle>
          </div>
        </fieldset>
      )}
      <Field label={portion ? "How many" : "Grams"} error={error}>
        <input
          className={inputClass}
          inputMode="decimal"
          value={count}
          disabled={store.disabled}
          onChange={(event) => {
            setCount(event.target.value);
            setError(undefined);
          }}
        />
      </Field>
      {valid && (
        <p className="text-sm text-stone-600" data-testid="scan-amount">
          {grams} g{product.per100g.kcal !== null && ` · ${Math.round((product.per100g.kcal * grams) / 100)} kcal`}
        </p>
      )}
      <ActionBar>
        <button type="button" className="link" onClick={onDone} disabled={store.disabled}>
          Cancel
        </button>
        <button type="submit" form="barcode-amount" className={buttonClass.primary} disabled={store.disabled}>
          Add to notes
        </button>
      </ActionBar>
    </form>
  );
}

export function Scanner({
  store,
  person,
  date,
  kicker,
  onQuick,
  onClose,
}: {
  store: Store;
  person: number;
  date: string;
  kicker: string;
  onQuick: () => void;
  onClose: () => void;
}) {
  const [error, setError] = useState<string>();
  const [camera, setCamera] = useState(false);
  const [typed, setTyped] = useState("");
  const [product, setProduct] = useState<ProductView | null>(null);

  const missing = store.failure?.message.includes("isn't in the USDA database");

  function lookUp(code: string) {
    if (!readGtin(code)) {
      setError("Check the digits under the barcode and enter the whole number.");
      requestAnimationFrame(() => focusFirstInvalid(document));
      return;
    }
    setCamera(false);
    setTyped(code);
    void store.run("Looking up the barcode…", async () => {
      const answer = await store.request<{ product: ProductView }>("POST", "/api/intake/barcode/lookup", { code });
      setProduct(answer.product);
    });
  }

  function close() {
    store.setFailure(null);
    onClose();
  }

  return (
    <section className="flex flex-col gap-3">
      <PageHead
        kicker={kicker}
        title={product ? "Scan · Amount" : missing ? "Barcode · No match" : camera ? "Barcode camera" : "Scan a barcode"}
        dish={4}
      />
      {product ? (
        <>
          <Status store={store} />
          <Amount store={store} product={product} person={person} date={date} onDone={close} />
          <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={() => setProduct(null)}>
            Not this one
          </button>
        </>
      ) : (
        <>
          <Status store={store} inline notice />
          {missing ? null : camera ? (
            <Camera onCode={lookUp} />
          ) : (
            <button
              type="button"
              className={`${buttonClass.primary} self-center`}
              disabled={store.disabled}
              onClick={() => setCamera(true)}
            >
              Use the camera
            </button>
          )}
          <form
            className="flex flex-col gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              lookUp(typed);
            }}
          >
            <Field label="Or type the number under it" error={error}>
              <input
                className={inputClass}
                inputMode="numeric"
                value={typed}
                maxLength={32}
                onChange={(event) => {
                  setTyped(event.target.value);
                  setError(undefined);
                }}
              />
            </Field>
            <button type="submit" className={`${buttonClass.primary} self-center`} disabled={store.disabled}>
              Look up
            </button>
          </form>
          {missing && (
            <button type="button" className="link self-start" onClick={onQuick}>
              Quick log
            </button>
          )}
          <button type="button" className="link self-start" disabled={store.disabled} onClick={close}>
            Cancel
          </button>
          <ActionBar>
            <button type="button" className="link" disabled={store.disabled} onClick={close}>
              Notes
            </button>
          </ActionBar>
        </>
      )}
    </section>
  );
}
