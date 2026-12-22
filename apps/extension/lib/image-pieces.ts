// P4.2: bounded rectangular tiles of the actual painted image. One cohort
// detaches together; its source is masked once until the cohort heals.
import { sourceOf, structuralPath } from "@webwiz/adapters";
import { IMAGE_MATERIAL } from "@webwiz/content";
import { isImageUrl, validHoleRect, type PageBox } from "@webwiz/render";
import type { Solid } from "@webwiz/sim";
import type { LiveWord } from "./pieces";
import { imageMassKg } from "./image-weight";
import { sourceIntact, type ImageSourceRecord } from "./source";
import { notePreview } from "./preview";

const MAX_IMAGE_GRID = 4;
/** Whole-image claims cover every possible tile index, even after reflow. */
export const wholeImageSpan = (el: Element) => ({ block: `image:${sourceOf(el)!}`, start: 0, end: MAX_IMAGE_GRID ** 2 });

export const imageTiles = (box: PageBox, density: number) => {
  if (!validHoleRect(box) || box.w < 40 || box.h < 40) return [];
  const mass = imageMassKg(box, density);
  if (!Number.isFinite(mass)) return [];
  const n = Math.min(MAX_IMAGE_GRID, Math.max(2, Math.ceil(Math.sqrt(mass / IMAGE_MATERIAL.carryLimitKg))));
  return Array.from({ length: n * n }, (_, i) => {
    const col = i % n, row = Math.floor(i / n);
    return {
      index: i, count: n * n, u: col / n, v: row / n, du: 1 / n, dv: 1 / n,
      box: { x: box.x + box.w * col / n, y: box.y + box.h * row / n, w: box.w / n, h: box.h / n },
    };
  });
};

export const measureImage = (el: Element, solid: Solid, generation: number, em: number, density: number): LiveWord[] => {
  notePreview("ww-preview-images");
  const win = el.ownerDocument.defaultView;
  if (!win || !(el instanceof win.HTMLImageElement) || !el.complete || !el.naturalWidth || !el.naturalHeight ||
      solid.source === undefined || sourceOf(el) !== solid.source || el.closest("button, label, form, [contenteditable=true]")) return [];
  const src = el.currentSrc || el.src;
  if (!isImageUrl(src)) return [];
  const cs = win.getComputedStyle(el);
  if (cs.visibility !== "visible" || cs.opacity !== "1" || cs.transform !== "none" || cs.clipPath !== "none" ||
      cs.filter !== "none" || cs.boxShadow !== "none" || cs.borderRadius !== "0px" || cs.objectFit !== "fill" ||
      el.style.getPropertyPriority("visibility") === "important" ||
      [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth, cs.paddingTop, cs.paddingRight, cs.paddingBottom, cs.paddingLeft].some((v) => Number.parseFloat(v) !== 0)) return [];
  const r = el.getBoundingClientRect();
  const box = { x: r.left + win.scrollX, y: r.top + win.scrollY, w: r.width, h: r.height };
  if (Math.abs(box.x - solid.x) > 0.25 || Math.abs(box.y - solid.y) > 0.25 ||
      Math.abs(box.w - solid.w) > 0.25 || Math.abs(box.h - solid.h) > 0.25) return [];
  const selector = structuralPath(el.ownerDocument, el);
  if (!selector || selector.length > 512) return [];
  const group = `image:${solid.source}`;
  // Use the exact scanner rectangle after verifying the fresh measurement,
  // so image sensors share the solid face and never lose its strike tie.
  const home = { x: solid.x, y: solid.y, w: solid.w, h: solid.h };
  return imageTiles(home, density).map((tile) => {
    const { index, count, u, v, du, dv } = tile;
    const source: ImageSourceRecord = { kind: "image", el, selector, src, generation, group, count, u, v, du, dv, whole: home };
    return {
      key: `${group}:${index}`, group, interval: { block: group, start: index, end: index + 1 },
      anchor: { kind: "box", block: { fp: 0, occ: 0, sec: 0, ord: 0, quote: "" }, u, v },
      box: tile.box, ranges: [], rects: [tile.box], source, unchanged: () => sourceIntact(source, generation),
      snapshot: { kind: "image", role: "body", w: tile.box.w / em, h: tile.box.h / em },
      line: solid.id, sourceSolid: solid.id,
    };
  });
};
