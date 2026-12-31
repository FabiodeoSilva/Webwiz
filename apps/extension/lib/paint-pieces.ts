// U3.1: independent, flat paint surfaces, not element-tag physics.
// Only admit a paint layer when it matches an existing solid exactly.
import { flatFrameWidths, sourceOf, structuralPath, type FrameWidths } from "@webwiz/adapters";
import { validHoleRect, type PageBox } from "@webwiz/render";
import type { MatterBond, Platform, Solid } from "@webwiz/sim";
import type { LiveWord } from "./pieces";
import { emptyPaintBox, sourceIntact, type PaintLayer, type PaintSourceRecord } from "./source";
import { notePreview } from "./preview";
import { ruleSegmentCount } from "./rule-pieces";

const SIDES = ["top", "right", "bottom", "left"] as const;
const close = (a: number, b: number) => Math.abs(a - b) <= 0.25;
export const opaquePaint = (color: string) => {
  const match = /^rgb\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*\)$/.exec(color);
  return !!match && match.slice(1).every((v) => Number(v) <= 255);
};

export const paintRect = (box: PageBox, layer: PaintLayer, thickness: number, frame?: FrameWidths): PageBox => {
  switch (layer) {
    case "top": return { ...box, h: thickness };
    case "bottom": return { ...box, y: box.y + box.h - thickness, h: thickness };
    case "left": return { ...box, y: box.y + (frame?.[0] ?? 0), w: thickness, h: box.h - (frame?.[0] ?? 0) - (frame?.[2] ?? 0) };
    case "right": return { ...box, x: box.x + box.w - thickness, y: box.y + (frame?.[0] ?? 0), w: thickness, h: box.h - (frame?.[0] ?? 0) - (frame?.[2] ?? 0) };
    case "background": return box;
  }
};

export const paintTiles = (box: PageBox, layer: PaintLayer, stroke = false): PageBox[] => {
  if (!validHoleRect(box)) return [];
  const rows = layer === "background" && !stroke ? 2 : layer === "left" || layer === "right" ? 3 : 1;
  const cols = layer === "background" && !stroke ? 2 : rows === 1 ? 3 : 1;
  if (box.w / cols < 1 || box.h / rows < 1) return [];
  return Array.from({ length: rows * cols }, (_, i) => ({
    x: box.x + box.w * (i % cols) / cols, y: box.y + box.h * Math.floor(i / cols) / rows,
    w: box.w / cols, h: box.h / rows,
  }));
};

/**
 * P3 B3: a border side as a row of segments, as for a rule (`ruleSegmentCount` along it), from the
 * element's box and its border widths [top, right, bottom, left]. A horizontal side's middle,
 * between the vertical sides, is divided equally and its corners go to its end segments; a
 * vertical side lies between the horizontal ones and is divided equally. So each segment is one
 * pixel of the element's nine-slice mask, stretched (frame-mask.ts).
 */
export const sideSegments = (box: PageBox, layer: Exclude<PaintLayer, "background">, widths: FrameWidths): PageBox[] => {
  const [t, r, b, l] = widths;
  if (layer === "top" || layer === "bottom") {
    const h = layer === "top" ? t : b, y = layer === "top" ? box.y : box.y + box.h - b, mid = box.w - l - r;
    if (!(h > 0 && mid > 0)) return [];
    const n = ruleSegmentCount(mid);
    return Array.from({ length: n }, (_, i) => {
      const x0 = i === 0 ? box.x : box.x + l + mid * i / n, x1 = i === n - 1 ? box.x + box.w : box.x + l + mid * (i + 1) / n;
      return { x: x0, y, w: x1 - x0, h };
    });
  }
  const w = layer === "left" ? l : r, x = layer === "left" ? box.x : box.x + box.w - r, mid = box.h - t - b;
  if (!(w > 0 && mid > 0)) return [];
  const n = ruleSegmentCount(mid);
  return Array.from({ length: n }, (_, i) => ({ x, y: box.y + t + mid * i / n, w, h: mid / n }));
};
/** The element's nine-slice grid (P3 B3): segments across its horizontal sides, down its vertical ones (1 where it has none). */
export const sideGrid = (box: PageBox, widths: FrameWidths): { across: number; down: number } => {
  const [t, r, b, l] = widths;
  return { across: (t > 0 || b > 0) && box.w - l - r > 0 ? ruleSegmentCount(box.w - l - r) : 1,
    down: (l > 0 || r > 0) && box.h - t - b > 0 ? ruleSegmentCount(box.h - t - b) : 1 };
};

// Authored adjacency, independent of the array's order or the HTML element.
// A diagonal point contact is not a bond.
export const paintBonds = (words: readonly Pick<LiveWord, "key" | "box">[]): MatterBond[] => {
  const bonds: MatterBond[] = [];
  for (let i = 0; i < words.length; i++) for (let j = i + 1; j < words.length; j++) {
    const a = words[i]!, b = words[j]!;
    const overlapX = Math.min(a.box.x + a.box.w, b.box.x + b.box.w) - Math.max(a.box.x, b.box.x);
    const overlapY = Math.min(a.box.y + a.box.h, b.box.y + b.box.h) - Math.max(a.box.y, b.box.y);
    const vertical = close(a.box.x + a.box.w, b.box.x) || close(b.box.x + b.box.w, a.box.x);
    const horizontal = close(a.box.y + a.box.h, b.box.y) || close(b.box.y + b.box.h, a.box.y);
    const spanPx = vertical && overlapY > 0.25 ? overlapY : horizontal && overlapX > 0.25 ? overlapX : 0;
    if (spanPx > 0) bonds.push({ a: a.key, b: b.key, spanPx });
  }
  return bonds;
};

export const measurePaint = (el: Element, surface: Solid | Platform, generation: number, em: number, frames = false, masked = false): LiveWord[] => {
  notePreview("ww-preview-paint");
  const rule = "kind" in surface;
  if (rule && surface.kind !== "rule") return [];
  const win = el.ownerDocument.defaultView;
  if (!win || !(el instanceof win.HTMLElement) || surface.source === undefined || sourceOf(el) !== surface.source ||
      el.matches("html, body, img, video, audio, canvas, iframe, object, embed, input, textarea, select") ||
      el.closest("a, button, label, form, [contenteditable]:not([contenteditable=false]), table")) return [];
  const cs = win.getComputedStyle(el);
  if (cs.visibility !== "visible" || cs.opacity !== "1" || cs.transform !== "none" || cs.clipPath !== "none" ||
      cs.filter !== "none" || cs.boxShadow !== "none" || cs.borderRadius !== "0px" || (!masked && cs.borderImageSource !== "none")) return [];
  const r = el.getBoundingClientRect();
  const box = { x: r.left + win.scrollX, y: r.top + win.scrollY, w: r.width, h: r.height };
  const widths = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map(Number.parseFloat);
  const styles = [cs.borderTopStyle, cs.borderRightStyle, cs.borderBottomStyle, cs.borderLeftStyle];
  const colors = [cs.borderTopColor, cs.borderRightColor, cs.borderBottomColor, cs.borderLeftColor];
  const active = widths.flatMap((w, i) => w > 0 ? [i] : []);
  if (!widths.every(Number.isFinite)) return [];
  let layer: PaintLayer;
  let color: string;
  let measured: PageBox;
  let frame: FrameWidths | undefined;
  if (!rule && active.length === 0 && emptyPaintBox(el) && cs.backgroundImage === "none" &&
      cs.backgroundClip === "border-box" && el.style.getPropertyPriority("clip-path") !== "important") {
    for (const pseudo of ["::before", "::after"]) {
      const content = win.getComputedStyle(el, pseudo).content;
      if (content !== "none" && content !== "normal") return [];
    }
    layer = "background"; color = cs.backgroundColor; measured = box;
  } else if (frames && active.length >= 1) {
    // A border side is masked by the element's nine-slice image (P3 B3): without it (a page whose
    // CSP refuses our image, `frames` false), its sides stay page.
    if (["border", "border-image", "border-image-source", "border-image-slice", "border-image-width", "border-image-repeat", "border-image-outset"].some((k) => el.style.getPropertyPriority(k) === "important")) return [];
    if (active.length > 1) {
      const widths = flatFrameWidths(cs);
      if (!widths || widths[0] + widths[2] >= box.h || widths[1] + widths[3] >= box.w) return [];
      frame = widths;
    }
    const matches = active.flatMap((i) => {
      const layer = SIDES[i]!;
      if (styles[i] !== "solid" || widths[i]! < 1 || !opaquePaint(colors[i]!)) return [];
      const rect = paintRect(box, layer, widths[i]!, frame);
      const thin = (layer === "top" || layer === "bottom") && rect.h <= 4;
      // Thin single horizontal strokes remain P3. Frame rules use paint masks.
      if (rule ? !frame || !thin : thin) return [];
      const match = rule
        ? close(rect.x, surface.x0) && close(rect.x + rect.w, surface.x1) && close(rect.y, surface.y)
        : close(rect.x, surface.x) && close(rect.y, surface.y) && close(rect.w, surface.w) && close(rect.h, surface.h);
      return match ? [{ layer, color: colors[i]!, rect }] : [];
    });
    if (matches.length !== 1) return [];
    ({ layer, color, rect: measured } = matches[0]!);
  } else return [];
  if (!opaquePaint(color) || !validHoleRect(measured) ||
      (!rule && (!close(measured.x, surface.x) || !close(measured.y, surface.y) || !close(measured.w, surface.w) || !close(measured.h, surface.h)))) return [];
  // Thick, uniformly painted HRs are solid colliders. Keep that collision
  // geometry and detach three thirds through the shared whole-paint mask.
  const stroke = el.localName === "hr";
  if (stroke && (rule || layer !== "background" || measured.h <= 4 || measured.w < 12 || measured.w <= measured.h)) return [];
  const selector = structuralPath(el.ownerDocument, el);
  if (!selector || selector.length > 512) return [];
  const group = `paint:${surface.source}:${layer}`;
  const whole = rule ? { x: surface.x0, y: surface.y, w: surface.x1 - surface.x0, h: measured.h } : { x: surface.x, y: surface.y, w: surface.w, h: surface.h };
  // A border side (P3 B3) is a row of segments, as a rule is; a panel or a thick HR keeps its tiles.
  const border: FrameWidths | undefined = layer === "background" ? undefined : frame ?? [widths[0]!, widths[1]!, widths[2]!, widths[3]!];
  const tiles = border && layer !== "background" ? sideSegments(box, layer, border) : paintTiles(whole, layer, stroke);
  const grid = border ? sideGrid(box, border) : undefined;
  return tiles.map((tile, i) => {
    const source: PaintSourceRecord = { kind: "paint", el, selector, sourceId: surface.source!, layer, color, generation, group, count: tiles.length, whole, ...(stroke ? { stroke } : {}), ...(frame ? { frame } : {}), collision: rule ? "rule" : "solid",
      ...(grid ? { segment: { index: i, count: tiles.length, grid } } : {}) };
    return {
      key: `${group}:${i}`, group, interval: { block: group, start: i, end: i + 1 },
      anchor: { kind: "box", block: { fp: 0, occ: 0, sec: 0, ord: 0, quote: "" }, u: (tile.x - whole.x) / whole.w, v: (tile.y - whole.y) / whole.h },
      box: tile, ranges: [], rects: [tile], source, unchanged: () => sourceIntact(source, generation),
      snapshot: { kind: "word", role: "body", w: tile.w / em, h: tile.h / em },
      line: surface.id, ...(!rule ? { sourceSolid: surface.id } : {}),
    };
  });
};
