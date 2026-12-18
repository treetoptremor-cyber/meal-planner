"use client";

import { Problem } from "@/components/Problem";
import { EntryPage } from "@/components/shell/EntryPage";

/** Try again reloads the page, so whatever failed is asked for afresh. */
const reload = () => window.location.reload();

export default function AppError() {
  return (
    <EntryPage>
      <Problem retry={reload} />
    </EntryPage>
  );
}
