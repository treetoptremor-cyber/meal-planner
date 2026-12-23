"use client";

import Image from "next/image";
import { DISH_PAINTINGS, SCENE_PAINTINGS, type DishNumber } from "@/art";
import { useTableScene } from "@/components/shell/scene";
import { paintingFor, type PaintingKind } from "@/lib/art";

/** A dish painting. Decoration only, so it has no alt text; the dish is named beside it. */
export function Dish({ n, kind, size = 77, className = "" }: { n?: DishNumber; kind?: PaintingKind; size?: number; className?: string }) {
  const art = DISH_PAINTINGS[n ?? paintingFor(kind ?? "dinner")];
  return (
    <Image
      src={art}
      alt=""
      width={size}
      height={size}
      sizes={`${size}px`}
      unoptimized
      className={`painting shrink-0 ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

/**
 * The table scene, as a strip across the top of a page or a form. Its space is kept while the
 * choice is read from this browser, so nothing shifts when it appears.
 */
export function SceneStrip({ eager = true }: { eager?: boolean }) {
  const { scene } = useTableScene();
  return (
    <div className="scene-slot" data-testid="scene-strip">
      {scene && (
        <Image
          src={SCENE_PAINTINGS[scene]}
          alt=""
          data-scene={scene}
          unoptimized
          loading={eager ? "eager" : "lazy"}
          sizes="440px"
          width={SCENE_PAINTINGS[scene].width}
          height={SCENE_PAINTINGS[scene].height}
        />
      )}
    </div>
  );
}

/** The scene on a leaf of its own, as when it faces a form on the other page. */
export function ScenePage() {
  const { scene } = useTableScene();
  return (
    <div className="painting-page" data-testid="scene-page">
      {scene && (
        <Image
          src={SCENE_PAINTINGS[scene]}
          alt=""
          data-scene={scene}
          unoptimized
          loading="eager"
          sizes="390px"
          width={SCENE_PAINTINGS[scene].width}
          height={SCENE_PAINTINGS[scene].height}
        />
      )}
    </div>
  );
}
