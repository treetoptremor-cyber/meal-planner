"use client";

import { Problem } from "@/components/Problem";

export default function AppError({ retry }: { retry: () => void }) {
  return (
    <main className="mx-auto max-w-xl px-5 py-8">
      <Problem retry={retry} />
    </main>
  );
}
