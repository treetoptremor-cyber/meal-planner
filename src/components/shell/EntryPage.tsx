"use client";

import type { ReactNode } from "react";
import { SceneStrip, ScenePage } from "@/components/Painting";
import { NO_NOTEBOOK, NotebookContext, useSpreadQuery } from "./context";

/**
 * The login, save-result and error pages. A table painting faces the page: above the form on a
 * phone, and on the left page when there are two.
 */
export function EntryPage({ children }: { children: ReactNode }) {
  const spread = useSpreadQuery();
  return (
    // No slots here, so a saving strip or a sheet falls back to the page itself.
    <NotebookContext.Provider value={{ ...NO_NOTEBOOK, spread }}>
      <div className="book" data-spread={spread}>
        {spread && (
          <div className="leaf" aria-hidden="true">
            <ScenePage />
          </div>
        )}
        <div className="leaf">
          <main className="leaf-scroll flex flex-col" id="main">
            {!spread && <SceneStrip />}
            <div className={`flex flex-col gap-4 py-4 ${spread ? "my-auto" : ""}`}>
              {children}
            </div>
          </main>
        </div>
      </div>
    </NotebookContext.Provider>
  );
}
