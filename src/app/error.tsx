"use client";

import { Problem } from "@/components/Problem";
import { EntryPage } from "@/components/shell/EntryPage";

export default function AppError({ retry }: { retry: () => void }) {
  return (
    <EntryPage>
      <Problem retry={retry} />
    </EntryPage>
  );
}
