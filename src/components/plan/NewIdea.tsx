"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Dish } from "@/components/Painting";
import { Icon } from "@/components/shell/Icons";
import { buttonClass, Notice } from "@/components/ui";
import type { AiAllowance } from "@/lib/adapters/ai/limit";
import { paintingPair } from "@/lib/art";
import type { MealView } from "@/lib/plan/types";
import type { PlanStore } from "./Week";

/**
 * Something new: one meal, for one AI request. What is left is read when the sheet opens, so it is
 * never a stale count that stops someone. If it can't be read, the server still has the last word.
 */
export function NewIdea({
  store,
  meal,
  dinner,
  mock,
  onDone,
  onSwap,
}: {
  store: PlanStore;
  meal: MealView;
  /** The dinner this lunch's leftovers come from is what changes. */
  dinner: boolean;
  mock: boolean;
  onDone: () => void;
  onSwap: () => void;
}) {
  const [allowance, setAllowance] = useState<AiAllowance | null>(null);
  useEffect(() => {
    let current = true;
    fetch("/api/ai/allowance")
      .then((response) => (response.ok ? (response.json() as Promise<{ allowance: AiAllowance | null }>) : null))
      .then(
        (answer) => current && setAllowance(answer?.allowance ?? null),
        () => {},
      );
    return () => {
      current = false;
    };
    // Read again after a request that failed, which may be because there are none left.
  }, [store.failure]);

  const what = dinner ? "dinner" : meal.slot;
  if (allowance && (!allowance.left || allowance.appResets))
    return (
      <>
        <Notice>
          {allowance.left
            ? `The app has used today's AI requests. Try again ${allowance.appResets}.`
            : `No AI requests left${allowance.first ? "" : " today"}. You'll get more ${allowance.resets}.`}
        </Notice>
        <p className="quiet py-3">Swap uses saved recipes and costs no AI requests.</p>
        <div className="flex justify-center py-2">
          <button type="button" className={buttonClass.primary} disabled={store.disabled || (meal.locked && !dinner)} onClick={onSwap}>
            Swap from library
          </button>
        </div>
        <Link href="/profile?account=1" className="link">
          View account
        </Link>
      </>
    );
  return (
    <>
      <p className="quiet">Replace this {what} with one new AI idea that fits your household.</p>
      {allowance && (
        <p className="quiet">
          Uses 1 AI request · {allowance.left} of {allowance.of} left{allowance.first ? "" : " today"}
        </p>
      )}
      {mock && <Notice tone="good">No AI key is set, so this will be a made-up example.</Notice>}
      <button
        type="button"
        className="row"
        disabled={store.disabled}
        onClick={() =>
          void store.send("POST", `/api/plan/meals/${meal.id}/new${dinner ? "?dinner=1" : ""}`, undefined, "Writing a new idea…", onDone)
        }
      >
        <Dish n={paintingPair({ slot: meal.slot })[0]} size={64} />
        <span className="main font-serif text-[18px]">Write a new idea</span>
        <Icon name="next" size={16} />
      </button>
    </>
  );
}
