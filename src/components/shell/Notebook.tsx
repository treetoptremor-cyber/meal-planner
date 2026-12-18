"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ScenePage } from "@/components/Painting";
import { LeafContext, NotebookContext, useSpreadQuery, type NotebookValue } from "./context";
import { Icon } from "./Icons";
import { LibrarySheet, MenuSheet } from "./Menus";
import { fillsRightPage, pageTitle } from "./nav";

type Element_ = HTMLElement | null;

/**
 * The open notebook. Below 720 px it is one page. From 720 px there are two equal pages with a
 * hairline seam, and from 780 px the book stays 780 px wide and centred. Each page scrolls on its
 * own while the masthead and the bottom actions stay where they are.
 */
export function Notebook({ children }: { children: ReactNode }) {
  const spread = useSpreadQuery();
  const pathname = usePathname();
  const [book, setBook] = useState<Element_>(null);
  // Each leaf has three places: its page, the saving strip and its bottom actions.
  const [leftBody, setLeftBody] = useState<Element_>(null);
  const [leftStrip, setLeftStrip] = useState<Element_>(null);
  const [leftBar, setLeftBar] = useState<Element_>(null);
  const [rightBody, setRightBody] = useState<Element_>(null);
  const [rightStrip, setRightStrip] = useState<Element_>(null);
  const [rightBar, setRightBar] = useState<Element_>(null);
  const [claims, setClaims] = useState<string[]>([]);
  const [menu, setMenu] = useState(false);
  const [library, setLibrary] = useState(false);

  const claimRight = useCallback((title = "") => {
    setClaims((current) => [...current, title]);
    return () =>
      setClaims((current) => {
        const at = current.lastIndexOf(title);
        return at < 0 ? current : current.toSpliced(at, 1);
      });
  }, []);

  const value: NotebookValue = useMemo(
    () => ({
      spread,
      book,
      left: { body: leftBody, strip: leftStrip, bar: leftBar },
      right: { body: rightBody, strip: rightStrip, bar: rightBar },
      claimRight,
    }),
    [spread, book, leftBody, leftStrip, leftBar, rightBody, rightStrip, rightBar, claimRight],
  );

  // A new page starts at its top. Opening a record on the right doesn't change the path, so a list
  // keeps its place. Layout effects run before a page's own effects, so a page can still scroll to something.
  const first = useRef(true);
  useLayoutEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    leftBody?.scrollTo({ top: 0 });
    rightBody?.scrollTo({ top: 0 });
  }, [pathname, leftBody, rightBody]);

  const rightTitle = claims.at(-1) || pageTitle(pathname);

  return (
    <NotebookContext.Provider value={value}>
      <div ref={setBook} className="book" data-spread={spread}>
        <div className="leaf">
          <header className="mast">
            <button type="button" className="mast-button" aria-label="Open menu" aria-haspopup="dialog" onClick={() => setMenu(true)}>
              <Icon name="menu" size={23} />
            </button>
            <Link href="/" className="wordmark">
              Déjeuner
            </Link>
            <button type="button" className="mast-button" aria-label="Recipe library" aria-haspopup="dialog" onClick={() => setLibrary(true)}>
              <Icon name="book" size={23} />
            </button>
          </header>
          <main ref={setLeftBody} className="leaf-scroll" id="main">
            <LeafContext.Provider value="left">{children}</LeafContext.Provider>
          </main>
          <div ref={setLeftStrip} />
          <div ref={setLeftBar} className="leaf-bar" />
        </div>
        {spread && (
          <div className="leaf">
            <div className="verso">
              <span className="kicker">{rightTitle}</span>
            </div>
            <div className="relative min-h-0 flex-1">
              <div ref={setRightBody} className="leaf-scroll h-full" data-testid="right-page" />
              {claims.length === 0 && !fillsRightPage(pathname) && (
                <div className="absolute inset-0">
                  <ScenePage />
                </div>
              )}
            </div>
            <div ref={setRightStrip} />
            <div ref={setRightBar} className="leaf-bar" />
          </div>
        )}
        <MenuSheet open={menu} onClose={() => setMenu(false)} />
        <LibrarySheet open={library} onClose={() => setLibrary(false)} />
      </div>
    </NotebookContext.Provider>
  );
}
