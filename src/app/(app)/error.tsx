"use client";

import { Problem } from "@/components/Problem";

export default function PageError({ retry }: { retry: () => void }) {
  return <Problem retry={retry} />;
}
