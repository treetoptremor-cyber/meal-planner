"use client";

import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { Problem } from "@/components/Problem";
import { ScenePage, SceneStrip } from "@/components/Painting";
import { useNotebook } from "@/components/shell/context";
import { fillsRightPage } from "@/components/shell/nav";

/** A page of the notebook that couldn't be shown: the table scene sits above it, or faces it. */
export default function PageError({ retry }: { retry: () => void }) {
  const notebook = useNotebook();
  const spread = Boolean(notebook?.spread);
  // Where the notebook shows no painting of its own, because the page would have filled that side.
  const facing = fillsRightPage(usePathname()) ? notebook?.right.body : null;
  return (
    <>
      {!spread && <SceneStrip />}
      <Problem retry={retry} />
      {spread && facing
        ? createPortal(
            <div className="h-full">
              <ScenePage />
            </div>,
            facing,
          )
        : null}
    </>
  );
}
