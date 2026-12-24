// B4's bake-on-settle variant (the architect's 2026-12-24 request): a dormant island's
// letters (ADR-030) painted once into canvas tiles in our layer, and painted again only
// when the island wakes or changes. Awake matter stays DOM text. No layout read here.
import type { DocumentLayer } from "./document-layer.js";
import { paintDebrisAtom, validateDebris, visibleDebris, type DebrisAtom, type DebrisSurface } from "./debris.js";

/** A tile's side, CSS px: an island is covered by as many as it needs, and only those with ink. */
export const BAKE_TILE_PX = 256;
/** Backing pixels per CSS px, at most (as the debris canvas). */
export const BAKE_MAX_DPR = 2;

export type BakedIsland = { tiles: number; atoms: number; destroy(): void };
export type BakeBox = { x: number; y: number; w: number; h: number };

/**
 * Paints `atoms` (document px) into tiles over `box`, inserted before `before` in our
 * layer (behind the DOM views). Throws, painting nothing, if the atoms aren't valid
 * debris or no 2D context is to be had: the host keeps their DOM views then.
 */
export function bakeIsland(layer: DocumentLayer, before: Node | null, box: BakeBox, atoms: readonly DebrisAtom[], dpr: number): BakedIsland {
  validateDebris(atoms);
  if (![box.x, box.y, box.w, box.h, dpr].every(Number.isFinite) || box.w < 0 || box.h < 0 || dpr <= 0) throw new RangeError("invalid bake box");
  const doc = layer.root.ownerDocument;
  const scale = Math.min(dpr, BAKE_MAX_DPR);
  const x0 = Math.floor(box.x) - 2, y0 = Math.floor(box.y) - 2;
  const x1 = Math.ceil(box.x + box.w) + 2, y1 = Math.ceil(box.y + box.h) + 2;
  const made: HTMLCanvasElement[] = [];
  try {
    for (let ty = y0; ty < y1; ty += BAKE_TILE_PX) {
      for (let tx = x0; tx < x1; tx += BAKE_TILE_PX) {
        const w = Math.min(BAKE_TILE_PX, x1 - tx), h = Math.min(BAKE_TILE_PX, y1 - ty);
        const tile: DebrisSurface = { x: tx, y: ty, width: w, height: h, pixelWidth: Math.ceil(w * scale), pixelHeight: Math.ceil(h * scale), scaleX: scale, scaleY: scale };
        const ink = atoms.filter((a) => visibleDebris(a, tile));
        if (!ink.length) continue;
        const el = doc.createElement("canvas");
        el.className = "ww-baked";
        el.setAttribute("aria-hidden", "true");
        el.width = tile.pixelWidth;
        el.height = tile.pixelHeight;
        Object.assign(el.style, {
          position: "absolute", top: "0px", left: "0px", width: `${w}px`, height: `${h}px`,
          transform: `translate3d(${tx}px, ${ty}px, 0px)`, pointerEvents: "none", contain: "strict", display: "block",
        });
        const c = el.getContext("2d", { alpha: true });
        if (!c) throw new Error("bake: Canvas2D unavailable");
        c.setTransform(scale, 0, 0, scale, 0 - tx * scale, 0 - ty * scale);
        for (const a of ink) paintDebrisAtom(c, a);
        made.push(el);
      }
    }
  } catch (e) {
    for (const el of made) { el.width = 1; el.height = 1; }
    throw e;
  }
  // Published only once every tile is painted.
  for (const el of made) layer.root.insertBefore(el, before);
  return {
    tiles: made.length,
    atoms: atoms.length,
    destroy() {
      for (const el of made) { el.width = 1; el.height = 1; el.remove(); }
      made.length = 0;
    },
  };
}
