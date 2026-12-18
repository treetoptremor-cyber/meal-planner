"use client";

import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { LeafContext, useNotebook } from "./context";

/**
 * Lists with a record to open (Recipe library, Prep, Foods, Profile). On a phone a record opens
 * under its row, as it always has. With two pages the list stays where it is, keeping its scroll
 * position, and the one record that is open shows on the right page. The first record is open by
 * default, and with nothing to open, `empty` is shown instead.
 */
interface Selection {
  spread: boolean;
  selected: string | null;
  select: (id: string | null) => void;
}
const SelectionContext = createContext<Selection | null>(null);

export function RecordList({
  title,
  firstId,
  initialId,
  empty,
  children,
}: {
  /** What the right page is called, in its heading. */
  title: string;
  /** The first record's id, or null when the list is empty. */
  firstId: string | null;
  /** A record the page was opened on. */
  initialId?: string;
  /** The list's first useful action, shown on the right when there is no record. */
  empty?: ReactNode;
  children: ReactNode;
}) {
  const notebook = useNotebook();
  const spread = Boolean(notebook?.spread);
  const claimRight = notebook?.claimRight;
  const rightBody = notebook?.right.body;
  const [chosen, setChosen] = useState<string | null>(initialId ?? null);
  const [none, setNone] = useState(false);
  // The record chosen, else the first, unless it was closed on purpose.
  const selected = chosen ?? (none ? null : firstId);

  const fills = firstId !== null || Boolean(empty);
  useEffect(() => {
    if (!spread || !claimRight || !fills) return;
    return claimRight(title);
  }, [spread, claimRight, title, fills]);

  const select = (id: string | null) => {
    setChosen(id);
    setNone(id === null);
  };
  return (
    <SelectionContext.Provider value={{ spread, selected, select }}>
      {children}
      {spread && rightBody && firstId === null && empty
        ? createPortal(<LeafContext.Provider value="right">{empty}</LeafContext.Provider>, rightBody)
        : null}
    </SelectionContext.Provider>
  );
}

/**
 * A row's open state. On a phone it is the row's own, as before. With two pages it is shared by the
 * list, so opening one record closes the one before it.
 */
export function useRecord(id: string, initiallyOpen = false): [boolean, (open: boolean) => void] {
  const list = useContext(SelectionContext);
  const [own, setOwn] = useState(initiallyOpen);
  if (list?.spread) return [list.selected === id, (open) => list.select(open ? id : null)];
  return [own, setOwn];
}

/** Where a record's open contents go: under its row on a phone, on the right page with two. */
export function RecordView({
  open,
  title,
  heading = true,
  children,
}: {
  open: boolean;
  title: string;
  /** False when the contents bring their own heading. */
  heading?: boolean;
  children: ReactNode;
}) {
  const notebook = useNotebook();
  const spread = Boolean(notebook?.spread);
  const claimRight = notebook?.claimRight;
  const body = notebook?.right.body;
  useEffect(() => {
    if (!open || !spread || !claimRight) return;
    return claimRight(title);
  }, [open, spread, claimRight, title]);

  if (!open) return null;
  if (spread) {
    if (!body) return null;
    return createPortal(
      <LeafContext.Provider value="right">
        <div className="pb-4" data-testid="record">
          {heading && <h2 className="mb-3 text-[22px]">{title}</h2>}
          {children}
        </div>
      </LeafContext.Provider>,
      body,
    );
  }
  return <>{children}</>;
}
