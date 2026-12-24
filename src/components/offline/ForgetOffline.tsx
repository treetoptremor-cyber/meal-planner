"use client";

import { useEffect } from "react";
import { clearOffline } from "@/lib/offline-list";

/** On the login page: nobody is signed in, so the last person's list goes. */
export function ForgetOffline() {
  useEffect(clearOffline, []);
  return null;
}
