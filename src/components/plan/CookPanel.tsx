"use client";

import { useEffect, useState } from "react";
import { buttonClass } from "@/components/ui";
import type { CookPreview } from "@/lib/plan/types";
import { useTakes } from "./Takes";
import type { PlanStore } from "./Week";

/**
 * What cooking a meal, or making an extra, takes from the pantry, to check and change before
 * anything is saved. `url` gives the preview and takes the confirmed amounts.
 */
export function CookPanel({
  store,
  url,
  confirm: label,
  onClose,
}: {
  store: PlanStore;
  url: string;
  /** What the button that saves says. */
  confirm: string;
  onClose: () => void;
}) {
  const [preview, setPreview] = useState<CookPreview | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const takes = useTakes(preview);

  useEffect(() => {
    void store.run("Checking your pantry…", async () => setPreview(await store.request<CookPreview>("GET", url)));
    // Once, when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const cancel = (
    <button type="button" className={buttonClass.secondary} disabled={store.disabled} onClick={onClose}>
      Cancel
    </button>
  );
  if (!preview) return <div className="flex flex-col items-start border-t border-stone-200 pt-3">{cancel}</div>;

  function confirm() {
    const read = takes.read();
    if ("error" in read) return setProblem(read.error);
    setProblem(null);
    void store.send("POST", url, read, "Updating your pantry…", onClose);
  }

  return (
    <div className="flex flex-col gap-4 border-t border-stone-200 pt-3">
      <div>
        <h4 className="font-semibold">Take from the pantry</h4>
        <p className="text-sm text-stone-600">
          For {preview.servings} {preview.servings === 1 ? "serving" : "servings"}. Change anything that&apos;s different.
        </p>
      </div>

      {takes.fields}

      {problem && (
        <p role="alert" className="text-madder-700">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={buttonClass.primary} disabled={store.disabled} onClick={confirm}>
          {label}
        </button>
        {cancel}
      </div>
    </div>
  );
}
