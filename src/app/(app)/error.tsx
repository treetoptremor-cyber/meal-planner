"use client";

import { Problem } from "@/components/Problem";
import { SceneStrip } from "@/components/Painting";
import { useNotebook } from "@/components/shell/context";
import { FacingScene } from "@/components/shell/FacingScene";

/** A page of the notebook that couldn't be shown: the table scene sits above it, or faces it. */
/** Try again reloads the page, so whatever failed is asked for afresh. */
const reload = () => window.location.reload();

export default function PageError() {
  const spread = Boolean(useNotebook()?.spread);
  return (
    <>
      {!spread && <SceneStrip />}
      <Problem retry={reload} />
      <FacingScene />
    </>
  );
}
