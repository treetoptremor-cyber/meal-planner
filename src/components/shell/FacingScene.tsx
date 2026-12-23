"use client";

import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { ScenePage } from "@/components/Painting";
import { useNotebook } from "./context";
import { fillsRightPage } from "./nav";

/**
 * The table scene on the right-hand page, for a menu page that has nothing of its own to put there
 * (it failed, or there is no household yet). Other pages already get the scene by default.
 */
export function FacingScene() {
  const notebook = useNotebook();
  const facing = fillsRightPage(usePathname()) && notebook?.spread ? notebook.right.body : null;
  if (!facing) return null;
  return createPortal(
    <div className="h-full">
      <ScenePage />
    </div>,
    facing,
  );
}
