"use client";

import { useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LeafContext, useNotebook } from "./context";

/**
 * Two pages that go together (Today with This Week, Pantry with Shopping List). On a phone only
 * the one named by `primary` shows. From 720 px both do, side by side, each on its own page.
 */
export function Pair({
  left,
  right,
  primary,
  rightTitle,
}: {
  left: ReactNode;
  right: ReactNode;
  primary: "left" | "right";
  /** What the right page is called, in its heading. */
  rightTitle: string;
}) {
  const notebook = useNotebook();
  const spread = Boolean(notebook?.spread);
  const claimRight = notebook?.claimRight;
  const leftBody = notebook?.left.body;
  const rightBody = notebook?.right.body;

  useEffect(() => {
    if (!spread || !claimRight) return;
    return claimRight(rightTitle);
  }, [spread, claimRight, rightTitle]);

  if (!spread) return <>{primary === "left" ? left : right}</>;
  // Wait for both pages to exist before anything on them starts.
  if (!leftBody || !rightBody) return null;
  return (
    <>
      {createPortal(<LeafContext.Provider value="left">{left}</LeafContext.Provider>, leftBody)}
      {createPortal(<LeafContext.Provider value="right">{right}</LeafContext.Provider>, rightBody)}
    </>
  );
}
