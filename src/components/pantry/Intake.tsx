"use client";

import { useRef, useState } from "react";
import { buttonClass, Field, focusFirstInvalid, inputClass, Toggle } from "@/components/ui";
import { localToday } from "@/lib/pantry/amounts";
import { PANTRY_LIMITS, type ParseResult } from "@/lib/pantry/types";
import { EMPTY_ITEM, ItemFields, itemForm, readItemForm, stillWrong, type ItemErrors } from "./ItemFields";
import { shrinkPhoto } from "./photos";
import { Review } from "./Review";
import type { PantryStore } from "./usePantry";

export type IntakeMode = "type" | "photo" | "manual";

/**
 * The three ways to add food: typed, photographed or by hand. Typed and photo input go
 * to the review screen first. The planner's "anything new?" step can reuse this.
 */
export function Intake({
  store,
  initialMode,
  onReviewing,
  planAction,
  inSheet = false,
  onClose,
}: {
  store: PantryStore;
  inSheet?: boolean;
  planAction?: { run: () => void; disabled: boolean };
  onClose?: () => void;
  initialMode: IntakeMode | null;
  /** Lets the page hide the list while items are being reviewed. */
  onReviewing: (reviewing: boolean) => void;
}) {
  const [mode, setMode] = useState(initialMode ?? (inSheet ? "manual" : null));
  const [errors, setErrors] = useState<ItemErrors>({});
  const handRoot = useRef<HTMLDivElement>(null);
  const [text, setText] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [result, setResult] = useState<ParseResult | null>(null);
  const [manual, setManual] = useState(() => itemForm(EMPTY_ITEM));
  const [added, setAdded] = useState("");

  function show(next: ParseResult | null) {
    setResult(next);
    onReviewing(next !== null);
  }

  async function read(working: string, fill: (form: FormData) => Promise<void> | void) {
    setAdded("");
    await store.run(working, async () => {
      const form = new FormData();
      form.set("today", localToday());
      await fill(form);
      show(await store.request<ParseResult>("POST", "/api/pantry/parse", form));
    });
  }

  const readPhotos = () =>
    read(files.length > 1 ? "Reading your photos…" : "Reading your photo…", async (form) => {
      const photos = await Promise.all(files.map(shrinkPhoto));
      if (photos.reduce((total, photo) => total + photo.size, 0) > PANTRY_LIMITS.uploadBytes) {
        throw new Error("Those photos are too large. Try fewer at a time.");
      }
      photos.forEach((photo, index) => form.append("photos", photo, `photo-${index + 1}.jpg`));
    });

  async function addByHand() {
    const read = readItemForm(manual, EMPTY_ITEM);
    if ("errors" in read) {
      setErrors(read.errors);
      setTimeout(() => focusFirstInvalid(handRoot.current), 0);
      return;
    }
    setErrors({});
    setAdded("");
    await store.send("POST", "/api/pantry", { source: "manual", items: [read.item] }, "Saving…", () => {
      setAdded(`Added ${read.item.name}.`);
      setManual(itemForm(EMPTY_ITEM));
    });
  }

  if (result) {
    return (
      <Review
        store={store}
        result={result}
        planAction={planAction}
        onManual={() => {
          setMode("manual");
          setFiles([]);
          show(null);
        }}
        onDone={(saved) => {
          // After saving, start the next entry clean. After cancelling, keep what was typed.
          if (saved) setText("");
          // The file box is new after the review, so it has no photos in it.
          setFiles([]);
          show(null);
          if (saved) onClose?.();
        }}
      />
    );
  }

  const choose = (next: IntakeMode) => {
    setMode(mode === next && !inSheet ? null : next);
    // The file box starts empty each time it is shown.
    setFiles([]);
    setAdded("");
  };

  return (
    <section className="flex flex-col gap-3" aria-labelledby={inSheet ? undefined : "add-heading"}>
      <h2 hidden={inSheet} id="add-heading" className="section-head !mt-0">
        Add food
      </h2>
      <div className="flex flex-wrap gap-2">
        <Toggle pressed={mode === "type"} onClick={() => choose("type")}>
          Type
        </Toggle>
        <Toggle pressed={mode === "photo"} onClick={() => choose("photo")}>
          Photo
        </Toggle>
        <Toggle pressed={mode === "manual"} onClick={() => choose("manual")}>
          By hand
        </Toggle>
      </div>

      {mode === "type" && (
        <>
          <Field label="What do you have?" hint="Separate items with commas or new lines.">
            <textarea
              className={`${inputClass} py-2`}
              rows={4}
              maxLength={PANTRY_LIMITS.textLength}
              placeholder="3 carrots, bunch of kale, 1 lb ground turkey, cumin"
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </Field>
          <button
            type="button"
            className={buttonClass.primary}
            disabled={store.disabled || !text.trim()}
            onClick={() => void read("Reading your items…", (form) => form.set("text", text))}
          >
            Read items
          </button>
        </>
      )}

      {mode === "photo" && (
        <>
          <Field
            label="Photos"
            hint={`Fridge, shelves or spice rack. Up to ${PANTRY_LIMITS.photos}. Photos are read, not kept.`}
          >
            <input
              className={`${inputClass} py-2`}
              type="file"
              accept="image/*"
              multiple
              onChange={(event) => {
                const chosen = [...(event.target.files ?? [])];
                if (chosen.length > PANTRY_LIMITS.photos) {
                  store.setFailure({ message: `Choose up to ${PANTRY_LIMITS.photos} photos at a time.` });
                  event.target.value = "";
                  return setFiles([]);
                }
                setFiles(chosen);
              }}
            />
          </Field>
          {files.length > 0 && (
            <p className="text-sm text-stone-600">
              {files.length} {files.length === 1 ? "photo" : "photos"} chosen.
            </p>
          )}
          <button
            type="button"
            className={buttonClass.primary}
            disabled={store.disabled || !files.length}
            onClick={() => void readPhotos()}
          >
            {files.length > 1 ? "Read photos" : "Read photo"}
          </button>
        </>
      )}

      {mode === "manual" && (
        <>
          <div ref={handRoot}>
            <ItemFields form={manual} base={EMPTY_ITEM} errors={errors}
              onChange={(next) => { setErrors((current) => stillWrong(current, manual, next)); setManual(next); }} />
          </div>
          <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={() => void addByHand()}>
            Add item
          </button>
        </>
      )}
      {added && <p role="status">{added}</p>}
    </section>
  );
}
