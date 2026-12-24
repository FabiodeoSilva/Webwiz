// P1.5 bounded debris painter. The host reserves capacity and owns paint routing.
// Coordinates are CSS document pixels, never measured from the DOM here.
import type { DocumentLayer } from "./document-layer.js";
import type { PropTextStyle } from "./props.js";

/** Provisional experimental limits; they are not new acceptance gates. */
export const DEBRIS_LIMITS = {
  tilePx: 128,
  maxDpr: 2,
  maxBackingSide: 4096,
  maxBackingPixels: 8 * 1024 * 1024,
  maxAtoms: 512,
  maxTextUnits: 200,
} as const;

export type DebrisViewport = { x: number; y: number; width: number; height: number; dpr: number };
export type DebrisSurface = {
  x: number; y: number; width: number; height: number;
  pixelWidth: number; pixelHeight: number; scaleX: number; scaleY: number;
};
export type DebrisAtom = {
  /** Stable source identity. Body splits do not change the atom's identity. */
  id: string;
  x: number; y: number; w: number; h: number; angle: number;
  text: string; style: PropTextStyle;
};
export type DebrisStats = {
  submitted: number; drawn: number; offscreen: number; backingPixels: number; reallocations: number;
};

const positive = (n: number) => Number.isFinite(n) && n > 0;

/**
 * Snap the origin to a grid and size from the viewport, not the page. At least
 * one tile of overscan on each side covers ordinary native scrolling between
 * draws. A one-pixel viewport movement within a tile does not reallocate.
 * The backing store is independently bounded even for giant / high-DPR views.
 */
export function planDebrisSurface(view: DebrisViewport): DebrisSurface {
  const { tilePx, maxDpr, maxBackingSide, maxBackingPixels } = DEBRIS_LIMITS;
  if (!Number.isFinite(view.x) || !Number.isFinite(view.y) || !positive(view.width) || !positive(view.height) || !positive(view.dpr)) {
    throw new RangeError("invalid debris viewport");
  }
  const x = Math.floor(view.x / tilePx) * tilePx - tilePx;
  const y = Math.floor(view.y / tilePx) * tilePx - tilePx;
  const width = Math.ceil(view.width / tilePx) * tilePx + 3 * tilePx;
  const height = Math.ceil(view.height / tilePx) * tilePx + 3 * tilePx;
  if (![x, y, width, height].every(Number.isSafeInteger)) throw new RangeError("debris viewport exceeds safe CSS coordinate range");
  const scale = Math.min(view.dpr, maxDpr, maxBackingSide / width, maxBackingSide / height, Math.sqrt(maxBackingPixels / width / height));
  const pixelWidth = Math.max(1, Math.floor(width * scale));
  // Preserve the area bound even when an extreme viewport ratio rounds up a side to one pixel.
  const pixelHeight = Math.max(1, Math.min(maxBackingSide, Math.floor(height * scale), Math.floor(maxBackingPixels / pixelWidth)));
  return { x, y, width, height, pixelWidth, pixelHeight, scaleX: pixelWidth / width, scaleY: pixelHeight / height };
}

/** Rotated rectangle AABB, not its unrotated text box. Touching an edge can paint a pixel. */
export function visibleDebris(atom: Pick<DebrisAtom, "x" | "y" | "w" | "h" | "angle">, surface: DebrisSurface): boolean {
  const c = Math.abs(Math.cos(atom.angle)), s = Math.abs(Math.sin(atom.angle));
  const hx = (atom.w * c + atom.h * s) / 2;
  const hy = (atom.w * s + atom.h * c) / 2;
  return atom.x + hx >= surface.x && atom.x - hx <= surface.x + surface.width &&
    atom.y + hy >= surface.y && atom.y - hy <= surface.y + surface.height;
}

/** True only when the complete rotated AABB is within the backing surface. */
export function fullyCoveredDebris(atom: Pick<DebrisAtom, "x" | "y" | "w" | "h" | "angle">, surface: DebrisSurface): boolean {
  const c = Math.abs(Math.cos(atom.angle)), s = Math.abs(Math.sin(atom.angle));
  const hx = (atom.w * c + atom.h * s) / 2;
  const hy = (atom.w * s + atom.h * c) / 2;
  return atom.x - hx >= surface.x && atom.x + hx <= surface.x + surface.width &&
    atom.y - hy >= surface.y && atom.y + hy <= surface.y + surface.height;
}

/**
 * Fail before painting; there must never be an invisible collidable atom because
 * the visual layer silently truncates input. The host will reserve this capacity
 * before opening any hole. Culling is spatial only, and never changes ownership.
 */
export function validateDebris(atoms: readonly DebrisAtom[]): void {
  if (atoms.length > DEBRIS_LIMITS.maxAtoms) throw new RangeError("debris atom capacity exceeded");
  const ids = new Set<string>();
  for (const atom of atoms) {
    if (!atom.id || ids.has(atom.id)) throw new Error("invalid or duplicate debris identity");
    ids.add(atom.id);
    if (![atom.x, atom.y, atom.angle].every(Number.isFinite) || !positive(atom.w) || !positive(atom.h) ||
      !positive(atom.style.sizePx) || !positive(atom.style.weight) || atom.text.length === 0 || atom.text.length > DEBRIS_LIMITS.maxTextUnits ||
      !atom.style.family || !atom.style.color) throw new RangeError("invalid debris atom");
  }
}

/** One text atom, painted where it is (document px, in the context's transform), clipped to its box. */
export function paintDebrisAtom(c: CanvasRenderingContext2D, atom: DebrisAtom): void {
  c.save();
  try {
    c.translate(atom.x, atom.y);
    c.rotate(atom.angle);
    c.beginPath();
    c.rect(-atom.w / 2, -atom.h / 2, atom.w, atom.h);
    c.clip();
    // Reset before assigning CSS-derived values: canvas ignores invalid font/color
    // assignments, which must never inherit the previous fragment's paint.
    c.font = "14px sans-serif";
    c.font = `${atom.style.italic ? "italic" : "normal"} ${atom.style.weight} ${atom.style.sizePx}px ${atom.style.family}`;
    c.fillStyle = "#222";
    c.fillStyle = atom.style.color;
    c.textAlign = "center";
    c.textBaseline = "middle";
    c.direction = atom.style.dir === "rtl" ? "rtl" : "ltr";
    c.fillText(atom.text, 0, 0);
  } finally {
    c.restore();
  }
}

type SurfaceCanvas = HTMLCanvasElement;
export type DebrisRenderer = {
  draw(view: DebrisViewport, atoms: readonly DebrisAtom[]): DebrisStats;
  /** Release the backing without disposing the painter; it may be remounted. */
  clear(): DebrisStats;
  destroy(): void;
};

/**
 * A lazy, single-canvas painter in the existing document shadow root. No
 * measuring, DOM query, async work, remote asset, per-atom view or HTML parsing.
 * Stable input order defines paint order; the host must use its canonical order.
 * The detached word is approximated by the existing safe text-style snapshot;
 * arbitrary CSS shaping is intentionally not claimed by this spike.
 */
export function createDebrisRenderer(layer: DocumentLayer, onFault?: (error: Error) => void): DebrisRenderer {
  let canvas: SurfaceCanvas | null = null;
  let ctx: CanvasRenderingContext2D | null = null;
  let previous: DebrisSurface | null = null;
  let destroyed = false;
  let reallocations = 0;
  let contextLost = false;
  const lost = (e: Event) => {
    if (e.currentTarget !== canvas || destroyed) return;
    contextLost = true;
    onFault?.(new Error("debris Canvas2D context lost"));
  };
  const release = () => {
    if (canvas) {
      canvas.removeEventListener("contextlost", lost);
      canvas.width = 1;
      canvas.height = 1;
      canvas.remove();
    }
    canvas = null;
    ctx = null;
    previous = null;
    contextLost = false;
  };
  const mount = () => {
    const el = layer.root.ownerDocument.createElement("canvas");
    el.className = "ww-debris";
    el.setAttribute("aria-hidden", "true");
    Object.assign(el.style, {
      position: "absolute", top: "0px", left: "0px", pointerEvents: "none",
      contain: "strict", display: "block",
    });
    // Obtain the drawing context before publishing anything to our layer.
    const context = el.getContext("2d", { alpha: true });
    if (!context) throw new Error("debris Canvas2D unavailable");
    // Behind Jay and ordinary DOM props. Held-piece compositing needs a playtest.
    layer.root.insertBefore(el, layer.root.firstChild);
    canvas = el;
    ctx = context;
    el.addEventListener("contextlost", lost);
  };
  const assertContext = (c: CanvasRenderingContext2D) => {
    if (contextLost || c.isContextLost?.()) throw new Error("debris Canvas2D context lost");
  };
  return {
    draw(view, atoms) {
      if (destroyed) throw new Error("debris renderer disposed");
      if (contextLost) throw new Error("debris Canvas2D context lost");
      validateDebris(atoms);
      const surface = planDebrisSurface(view);
      const visible = atoms.filter((atom) => visibleDebris(atom, surface));
      if (!visible.length) {
        // No active material: release backing storage. If material is merely
        // offscreen, retain one bounded backing to avoid scroll-boundary churn.
        if (atoms.length === 0) release();
        else if (canvas) canvas.style.visibility = "hidden";
        return { submitted: atoms.length, drawn: 0, offscreen: atoms.length,
          backingPixels: canvas ? canvas.width * canvas.height : 0, reallocations };
      }
      if (!canvas || !ctx) mount();
      const el = canvas!, c = ctx!;
      assertContext(c);
      if (el.style.visibility === "hidden") el.style.visibility = "visible";
      if (!previous || previous.pixelWidth !== surface.pixelWidth || previous.pixelHeight !== surface.pixelHeight) {
        // Shrink the necessary axis first: even an intermediate backing
        // allocation during a portrait/landscape resize must fit the pixel cap.
        if (surface.pixelWidth * el.height > DEBRIS_LIMITS.maxBackingPixels) {
          if (el.height !== surface.pixelHeight) el.height = surface.pixelHeight;
          if (el.width !== surface.pixelWidth) el.width = surface.pixelWidth;
        } else {
          if (el.width !== surface.pixelWidth) el.width = surface.pixelWidth;
          if (el.height !== surface.pixelHeight) el.height = surface.pixelHeight;
        }
        reallocations++;
      }
      if (!previous || previous.width !== surface.width || previous.height !== surface.height) {
        el.style.width = `${surface.width}px`;
        el.style.height = `${surface.height}px`;
      }
      if (!previous || previous.x !== surface.x || previous.y !== surface.y) {
        el.style.transform = `translate3d(${surface.x}px, ${surface.y}px, 0px)`;
      }
      previous = surface;
      assertContext(c);
      c.setTransform(1, 0, 0, 1, 0, 0);
      c.clearRect(0, 0, el.width, el.height);
      c.setTransform(surface.scaleX, 0, 0, surface.scaleY, -surface.x * surface.scaleX, -surface.y * surface.scaleY);
      for (const atom of visible) paintDebrisAtom(c, atom);
      assertContext(c);
      return { submitted: atoms.length, drawn: visible.length, offscreen: atoms.length - visible.length,
        backingPixels: surface.pixelWidth * surface.pixelHeight, reallocations };
    },
    clear() {
      if (destroyed) throw new Error("debris renderer disposed");
      release();
      return { submitted: 0, drawn: 0, offscreen: 0, backingPixels: 0, reallocations };
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      release();
    },
  };
}
