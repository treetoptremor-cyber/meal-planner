"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { SCENE_PAINTINGS, SCENES } from "@/art";
import { Dish } from "@/components/Painting";
import { buttonClass, Sheet } from "@/components/ui";
import { isExtraCourse, MEAL_TYPE_LABELS, type LibraryCard, type LibraryState } from "@/lib/library/types";
import { paintingFor, type PaintingKind } from "@/lib/art";
import { Icon } from "./Icons";
import { DESTINATIONS } from "./nav";
import { chooseScene, useTableScene, type SceneMode } from "./scene";

function Row({ href, onClick, children }: { href: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <Link href={href} className="sheet-row" onClick={onClick}>
      {children}
    </Link>
  );
}

/** The scene chooser: the four paintings uncropped, and Random. */
function SceneChooser({ onDone }: { onDone: () => void }) {
  const { mode, kept } = useTableScene();
  const choose = (next: SceneMode) => chooseScene(next);
  return (
    <>
      <div className="scene-grid">
        {SCENES.map(({ id, name }) => (
          <button key={id} type="button" className="scene-option" aria-pressed={mode === id} onClick={() => choose(id)}>
            <Image
              src={SCENE_PAINTINGS[id]}
              alt=""
              unoptimized
              loading="lazy"
              sizes="170px"
              width={SCENE_PAINTINGS[id].width}
              height={SCENE_PAINTINGS[id].height}
              className="aspect-[1.32] w-full object-cover mix-blend-multiply"
              style={{ maskImage: "radial-gradient(ellipse 73% 72%, #000 84%, transparent 100%)" }}
            />
            <span className="flex items-center justify-between gap-1 px-0.5 pt-1 text-[13px] font-semibold">
              {name}
              <Tick on={mode === id} />
            </span>
          </button>
        ))}
      </div>
      <button
        type="button"
        role="checkbox"
        aria-checked={mode === "random"}
        className="sheet-row mt-3"
        onClick={() => choose("random")}
      >
        <span className="min-w-0 flex-1">
          <b className="block font-semibold text-emerald-800">Random</b>
          <span className="field-help block">Cycle through all four paintings, one per opening.</span>
        </span>
        <Tick on={mode === "random"} />
      </button>
      {!kept && <p className="notice mt-2">This browser can only keep your choice for this session.</p>}
      <div className="flex justify-center">
        <button type="button" className={`${buttonClass.primary} mt-4`} onClick={onDone}>
          Done
        </button>
      </div>
    </>
  );
}

function Tick({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden="true"
      className={`grid size-[21px] shrink-0 place-items-center rounded-[6px_5px_7px_5px] border ${
        on ? "border-emerald-700 bg-emerald-700 text-white" : "border-stone-400"
      }`}
    >
      {on && <Icon name="check" size={14} />}
    </span>
  );
}

/** Every destination, Table scene and Log out. */
export function MenuSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [view, setView] = useState<"menu" | "scene">("menu");
  const { mode, scene } = useTableScene();
  const close = () => {
    onClose();
    setView("menu");
  };
  const sceneName = mode === "random" ? "Random" : (SCENES.find((entry) => entry.id === scene)?.name ?? "");
  return (
    <Sheet open={open} onClose={close} kicker="Déjeuner" title={view === "menu" ? "Kitchen notebook" : "Table scene"} focusKey={view}>
      {view === "scene" ? (
        <SceneChooser onDone={close} />
      ) : (
        <nav aria-label="Pages">
          {DESTINATIONS.map(({ href, label }) => (
            <Row key={href} href={href} onClick={close}>
              <span className="flex-1">{label}</span>
              <Icon name="next" size={16} />
            </Row>
          ))}
          <button type="button" className="sheet-row" onClick={() => setView("scene")}>
            <span className="min-w-0 flex-1">
              Table scene
              {sceneName && <small className="field-help block">{sceneName}</small>}
            </span>
            <Icon name="next" size={16} />
          </button>
          <form method="post" action="/api/auth/logout">
            <button type="submit" className="sheet-row">
              <span className="flex-1">Log out</span>
              <Icon name="next" size={16} />
            </button>
          </form>
        </nav>
      )}
    </Sheet>
  );
}

const kindOf = (card: LibraryCard): PaintingKind => {
  if (isExtraCourse(card.course)) return "extra";
  return card.mealTypes.find((type): type is "breakfast" | "lunch" | "dinner" => type === "breakfast" || type === "lunch" || type === "dinner") ?? "dinner";
};

/** A quick look at the library: a few recipes, Check these, and the way to the full page. */
export function LibrarySheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [state, setState] = useState<{ cards: LibraryCard[]; canEdit: boolean } | "failed" | null>(null);
  useEffect(() => {
    if (!open) return;
    let current = true;
    fetch("/api/library")
      .then((response) => (response.ok ? (response.json() as Promise<LibraryState>) : Promise.reject(new Error("failed"))))
      .then(
        (library) => current && setState({ cards: library.cards, canEdit: library.canEdit }),
        () => current && setState("failed"),
      );
    return () => {
      current = false;
      setState(null);
    };
  }, [open]);

  const cards = typeof state === "object" && state ? state.cards : [];
  const recent = cards.filter((card) => !card.check && card.state !== "blank").slice(0, 3);
  const canEdit = typeof state === "object" && state !== null && state.canEdit;
  // Only the owner sorts the shared library.
  const checking = canEdit ? cards.filter((card) => card.check).length : 0;
  return (
    <Sheet open={open} onClose={onClose} kicker="Your kitchen" title="Recipe library">
      <Link href="/library" className="sheet-row" onClick={onClose}>
        <span className="min-w-0 flex-1">
          Open library
          <small className="field-help block">{canEdit ? "Search, add or edit recipes" : "Search recipes"}</small>
        </span>
        <Icon name="next" size={16} />
      </Link>
      {state === null && <p className="field-help py-3">Loading recipes…</p>}
      {state === "failed" && (
        <p role="alert" className="notice notice-bad my-3">
          The library didn&apos;t load. Open the full library to try again.
        </p>
      )}
      {recent.map((card) => (
        <Link key={card.id} href={`/library?card=${card.id}`} className="sheet-row min-h-[88px]" onClick={onClose}>
          <Dish n={paintingFor(kindOf(card))} size={70} />
          <span className="min-w-0 flex-1">
            <span className="block font-display text-[19px] leading-tight text-emerald-800">{card.title}</span>
            <small className="field-help block">
              {isExtraCourse(card.course) ? "Extra" : card.mealTypes.map((type) => MEAL_TYPE_LABELS[type]).join(", ") || "Recipe"}
            </small>
          </span>
        </Link>
      ))}
      {state && state !== "failed" && recent.length === 0 && checking === 0 && (
        <p className="field-help py-3">{canEdit ? "Nothing in the library yet. Open it to add recipes by link." : "Nothing in the library yet."}</p>
      )}
      {checking > 0 && (
        <Link href="/library" className="sheet-row" onClick={onClose}>
          <span className="min-w-0 flex-1">
            Check these
            <small className="field-help block">
              {checking} {checking === 1 ? "recipe" : "recipes"} to classify
            </small>
          </span>
          <Icon name="next" size={16} />
        </Link>
      )}
    </Sheet>
  );
}
