"use client";

import { createContext, useContext, useSyncExternalStore } from "react";

export type Side = "left" | "right";

export interface Slots {
  /** Where a leaf's saving strip goes, directly above its bottom actions. */
  strip: HTMLElement | null;
  /** Where a leaf's bottom actions go. */
  bar: HTMLElement | null;
  /** The leaf's scrolling page. */
  body: HTMLElement | null;
}

export interface NotebookValue {
  /** Two pages are showing: the window is at least 720 px wide. */
  spread: boolean;
  /** The element sheets open in, covering both leaves. */
  book: HTMLElement | null;
  left: Slots;
  right: Slots;
  /** A page says it fills the right leaf, so it shows no default painting. Returns the way to let go. */
  claimRight: (title?: string) => () => void;
}

const EMPTY: Slots = { strip: null, bar: null, body: null };

/** Outside a notebook (the login page, say) there are no slots, so everything stays in the flow. */
export const NotebookContext = createContext<NotebookValue | null>(null);
export const NO_NOTEBOOK = { spread: false, book: null, left: EMPTY, right: EMPTY, claimRight: () => () => {} } as const;

/** Which leaf the code is rendering in. Portals keep context, so a record on the right still says "right". */
export const LeafContext = createContext<Side>("left");

export const useNotebook = () => useContext(NotebookContext);
export const useLeafSide = () => useContext(LeafContext);
/**
 * Whether the facing page is there too. A link to what it already shows (a list beside its record,
 * say) is left out then; a phone, with one page, keeps it.
 */
export const useSpread = () => Boolean(useContext(NotebookContext)?.spread);

const QUERY = "(min-width: 720px)";
const subscribe = (listener: () => void) => {
  const media = window.matchMedia(QUERY);
  media.addEventListener("change", listener);
  return () => media.removeEventListener("change", listener);
};

/** True from 720 px wide: two pages with a seam between them. Below that there is one page. */
export function useSpreadQuery(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(QUERY).matches,
    () => false,
  );
}
