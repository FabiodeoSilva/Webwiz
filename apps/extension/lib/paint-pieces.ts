// U3.1: independent, flat paint surfaces, not element-tag physics.
// Only admit a paint layer when it matches an existing solid exactly.
import { sourceOf, structuralPath } from "@webwiz/adapters";
import { validHoleRect, type PageBox } from "@webwiz/render";
import type { MatterBond, Solid } from "@webwiz/sim";
import type { LiveWord } from "./pieces";
import { emptyPaintBox, sourceIntact, type PaintLayer, type PaintSourceRecord } from "./source";

const SIDES = ["top", "right", "bottom", "left"] as const;
const close = (a: number, b: number) => Math.abs(a - b) <= 0.25;
export const opaquePaint = (color: string) => /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/.test(color);

export const paintRect = (box: PageBox, layer: PaintLayer, thickness: number): PageBox => {
  switch (layer) {
    case "top": return { ...box, h: thickness };
    case "bottom": return { ...box, y: box.y + box.h - thickness, h: thickness };
    case "left": return { ...box, w: thickness };
    case "right": return { ...box, x: box.x + box.w - thickness, w: thickness };
    case "background": return box;
  }
};

export const paintTiles = (box: PageBox, layer: PaintLayer): PageBox[] => {
  if (!validHoleRect(box)) return [];
  const rows = layer === "background" ? 2 : layer === "left" || layer === "right" ? 3 : 1;
  const cols = layer === "background" ? 2 : rows === 1 ? 3 : 1;
  if (box.w / cols < 1 || box.h / rows < 1) return [];
  return Array.from({ length: rows * cols }, (_, i) => ({
    x: box.x + box.w * (i % cols) / cols, y: box.y + box.h * Math.floor(i / cols) / rows,
    w: box.w / cols, h: box.h / rows,
  }));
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

export const measurePaint = (el: Element, solid: Solid, generation: number, em: number): LiveWord[] => {
  const win = el.ownerDocument.defaultView;
  if (!win || !(el instanceof win.HTMLElement) || solid.source === undefined || sourceOf(el) !== solid.source ||
      el.matches("html, body, hr, img, video, audio, canvas, iframe, object, embed, input, textarea, select") ||
      el.closest("a, button, label, form, [contenteditable]:not([contenteditable=false]), table")) return [];
  const cs = win.getComputedStyle(el);
  if (cs.visibility !== "visible" || cs.opacity !== "1" || cs.transform !== "none" || cs.clipPath !== "none" ||
      cs.filter !== "none" || cs.boxShadow !== "none" || cs.borderRadius !== "0px" || cs.borderImageSource !== "none") return [];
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
  if (active.length === 0 && emptyPaintBox(el) && cs.backgroundImage === "none" &&
      cs.backgroundClip === "border-box" && el.style.getPropertyPriority("clip-path") !== "important") {
    for (const pseudo of ["::before", "::after"]) {
      const content = win.getComputedStyle(el, pseudo).content;
      if (content !== "none" && content !== "normal") return [];
    }
    layer = "background"; color = cs.backgroundColor; measured = box;
  } else if (active.length === 1) {
    const i = active[0]!;
    if (styles[i] !== "solid" || widths[i]! < 1 ||
        ["border", "border-image", "border-image-source", "border-image-slice", "border-image-width", "border-image-repeat", "border-image-outset"].some((k) => el.style.getPropertyPriority(k) === "important")) return [];
    layer = SIDES[i]!; color = colors[i]!; measured = paintRect(box, layer, widths[i]!);
    // The scanner turns thin horizontal strokes into one-way rules; P3 owns those.
    if ((layer === "top" || layer === "bottom") && measured.h <= 4) return [];
  } else return [];
  if (!opaquePaint(color) || !validHoleRect(measured) ||
      !close(measured.x, solid.x) || !close(measured.y, solid.y) || !close(measured.w, solid.w) || !close(measured.h, solid.h)) return [];
  const selector = structuralPath(el.ownerDocument, el);
  if (!selector || selector.length > 512) return [];
  const group = `paint:${solid.source}:${layer}`;
  const whole = { x: solid.x, y: solid.y, w: solid.w, h: solid.h };
  const tiles = paintTiles(whole, layer);
  return tiles.map((tile, i) => {
    const source: PaintSourceRecord = { kind: "paint", el, selector, sourceId: solid.source!, layer, color, generation, group, count: tiles.length, whole };
    return {
      key: `${group}:${i}`, group, interval: { block: group, start: i, end: i + 1 },
      anchor: { kind: "box", block: { fp: 0, occ: 0, sec: 0, ord: 0, quote: "" }, u: (tile.x - whole.x) / whole.w, v: (tile.y - whole.y) / whole.h },
      box: tile, ranges: [], rects: [tile], source, unchanged: () => sourceIntact(source, generation),
      snapshot: { kind: "word", role: "body", w: tile.w / em, h: tile.h / em },
      line: solid.id, sourceSolid: solid.id,
    };
  });
};
