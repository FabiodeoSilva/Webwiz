// One click surface for ephemeral text holes. No layout reads, no page actions.
import type { DocumentLayer } from "./document-layer.js";
import type { PageBox } from "./props.js";

/** Provisional safety bound; not a claim about the browser's frame budget. */
export const MAX_POOLED_HOLE_RECTS = 120;
export const validHoleRect = (r: PageBox): boolean =>
  [r.x, r.y, r.w, r.h, r.x + r.w, r.y + r.h].every(Number.isFinite) && r.w > 0 && r.h > 0;

/** All rectangles have the same winding: overlapping holes remain filled, gaps do not. */
export const holePath = (rects: readonly PageBox[]): string =>
  rects.map((r) => `M ${r.x} ${r.y} H ${r.x + r.w} V ${r.y + r.h} H ${r.x} Z`).join(" ");

const SVG = "http://www.w3.org/2000/svg";
/** `max`: the rectangle budget (B4's measurement builds raise it; everything else uses the bound above). */
export const createHoleCatcherPool = (layer: DocumentLayer, max = MAX_POOLED_HOLE_RECTS) => {
  let regions = new Map<number, readonly PageBox[]>();
  let count = 0;
  let svg: SVGSVGElement | null = null;
  let path: SVGPathElement | null = null;
  let published = "";
  let depth = 0;
  let dirty = false;
  let disposed = false;

  const flush = () => {
    if (depth || !dirty || disposed) return;
    dirty = false;
    if (count === 0) {
      svg?.remove();
      svg = null;
      path = null;
      published = "";
      return;
    }
    const d = holePath([...regions.values()].flat());
    if (!svg) {
      const doc = layer.root.ownerDocument;
      svg = doc.createElementNS(SVG, "svg");
      svg.setAttribute("aria-hidden", "true");
      svg.setAttribute("focusable", "false");
      svg.setAttribute("data-ww-source-holes", "");
      Object.assign(svg.style, { position: "absolute", top: "0", left: "0", width: "100%", height: "100%", overflow: "hidden", pointerEvents: "none" });
      path = doc.createElementNS(SVG, "path");
      path.setAttribute("fill", "transparent");
      path.setAttribute("fill-rule", "nonzero");
      path.style.pointerEvents = "fill";
      svg.appendChild(path);
      // Behind all props: their native selection/interaction takes precedence.
      layer.root.insertBefore(svg, layer.root.firstChild);
    }
    if (published !== d) {
      path!.setAttribute("d", d);
      published = d;
    }
  };

  /** Validate the entire replacement before changing any state or hit geometry. */
  const replace = (next: ReadonlyMap<number, readonly PageBox[]>): boolean => {
    if (disposed) return false;
    let total = 0;
    for (const rects of next.values()) {
      total += rects.length;
      if (total > max || !rects.every(validHoleRect)) return false;
    }
    regions = new Map([...next].map(([id, rects]) => [id, rects.map((r) => ({ ...r }))]));
    count = total;
    dirty = true;
    flush();
    return true;
  };

  return {
    replace,
    set(id: number, rects: readonly PageBox[]): boolean {
      return replace(new Map(regions).set(id, rects));
    },
    remove(id: number) {
      if (regions.has(id)) {
        const next = new Map(regions);
        next.delete(id);
        replace(next);
      }
    },
    /** One path write for a whole publish/rollback/heal operation. Synchronous only. */
    batch<T>(fn: () => T): T {
      depth++;
      try {
        return fn();
      } finally {
        depth--;
        flush();
      }
    },
    remaining: () => max - count,
    status: () => ({ pooledHoles: regions.size, pooledRects: count, pooledNodes: svg ? 2 : 0 }),
    destroy() {
      disposed = true;
      regions.clear();
      count = 0;
      svg?.remove();
      svg = null;
      path = null;
    },
  };
};
