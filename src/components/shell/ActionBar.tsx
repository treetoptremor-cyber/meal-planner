"use client";

import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useLeafSide, useNotebook } from "./context";

/**
 * A page's bottom actions. They sit under the page's own scroll, so they stay in view, with the
 * saving strip directly above them.
 */
export function ActionBar({ children }: { children: ReactNode }) {
  const notebook = useNotebook();
  const side = useLeafSide();
  if (!notebook) return <div className="leaf-end">{children}</div>;
  const slot = notebook[side].bar;
  if (!slot) return null;
  return createPortal(<div className="leaf-end">{children}</div>, slot);
}
