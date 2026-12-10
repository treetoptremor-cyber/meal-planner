"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

/** Going Back can show a page kept from earlier. This re-reads it from the server. */
export function RefreshOnShow() {
  const router = useRouter();
  useEffect(() => router.refresh(), [router]);
  return null;
}
