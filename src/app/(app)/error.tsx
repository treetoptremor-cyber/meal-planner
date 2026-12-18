"use client";

import { Problem } from "@/components/Problem";
import { SceneStrip } from "@/components/Painting";
import { useNotebook } from "@/components/shell/context";
import { FacingScene } from "@/components/shell/FacingScene";

/** A page of the notebook that couldn't be shown: the table scene sits above it, or faces it. */
export default function PageError({ retry }: { retry: () => void }) {
  const spread = Boolean(useNotebook()?.spread);
  return (
    <>
      {!spread && <SceneStrip />}
      <Problem retry={retry} />
      <FacingScene />
    </>
  );
}
