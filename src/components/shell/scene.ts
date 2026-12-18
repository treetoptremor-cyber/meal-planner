"use client";

import { useSyncExternalStore } from "react";
import { SCENES, type SceneId } from "@/art";

/**
 * The table scene: one of four paintings, or Random, which goes through all four before it repeats
 * and never shows the same one twice running. The choice is kept in this browser only (local
 * storage, or session storage where local storage isn't available) and is never sent to the server.
 */
export const SCENE_KEY = "dejeuner.table.v2";

export type SceneMode = SceneId | "random";
interface Saved {
  mode: SceneMode;
  last?: number;
  remaining?: number[];
}

const IDS = SCENES.map((scene) => scene.id);
const isScene = (value: unknown): value is SceneId => IDS.includes(value as SceneId);

function read(): Saved {
  for (const kind of ["localStorage", "sessionStorage"] as const) {
    try {
      const saved = JSON.parse(window[kind].getItem(SCENE_KEY) ?? "{}") as Partial<Saved> | null;
      if (saved && typeof saved === "object" && (saved.mode === "random" || isScene(saved.mode))) return saved as Saved;
    } catch {
      // Unavailable or damaged: try the next place.
    }
  }
  // Nothing chosen yet: Random is the default.
  return { mode: "random" };
}

let keptLongTerm = true;
function write(saved: Saved) {
  for (const kind of ["localStorage", "sessionStorage"] as const) {
    try {
      window[kind].setItem(SCENE_KEY, JSON.stringify(saved));
      keptLongTerm = kind === "localStorage";
      return;
    } catch {
      // Try the next place.
    }
  }
  keptLongTerm = false;
}

/** The next scene for Random: not the last one, and not one already shown this round. */
export function nextRandom(saved: Pick<Saved, "last" | "remaining">, pick: () => number = Math.random): Saved {
  const left = Array.isArray(saved.remaining) ? IDS.filter((id) => saved.remaining!.includes(id)) : [];
  const pool = left.length ? left : IDS;
  const choices = pool.length > 1 ? pool.filter((id) => id !== saved.last) : pool;
  const next = choices[Math.floor(pick() * choices.length)];
  return { mode: "random", last: next, remaining: pool.filter((id) => id !== next) };
}

// What is showing in this opening of the app. Moving between pages doesn't change the scene.
interface Snapshot {
  scene: SceneId | null;
  mode: SceneMode | null;
  kept: boolean;
}
const NOTHING: Snapshot = { scene: null, mode: null, kept: true };
let snapshot: Snapshot = NOTHING;
const listeners = new Set<() => void>();
const set = (scene: SceneId, mode: SceneMode) => {
  snapshot = { scene, mode, kept: keptLongTerm };
  listeners.forEach((listener) => listener());
};

function open() {
  if (snapshot.scene !== null) return;
  const saved = read();
  if (saved.mode === "random") {
    const next = nextRandom(saved);
    write(next);
    snapshot = { scene: next.last as SceneId, mode: "random", kept: keptLongTerm };
  } else {
    snapshot = { scene: saved.mode, mode: saved.mode, kept: keptLongTerm };
  }
}

export function chooseScene(next: SceneMode) {
  open();
  const { scene, mode } = snapshot;
  if (next === "random") {
    // Switching to Random starts a round; staying on it leaves the scene as it is.
    if (mode === "random") return;
    const saved = nextRandom({ last: scene ?? undefined });
    write(saved);
    set(saved.last as SceneId, "random");
  } else {
    write({ mode: next, last: next, remaining: [] });
    set(next, next);
  }
}

export function useTableScene(): Snapshot {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    () => {
      open();
      return snapshot;
    },
    () => NOTHING,
  );
}
