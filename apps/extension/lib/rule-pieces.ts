// P3 B1: a simple HR or single horizontal border matching a scanner rule, as a row of
// whole-line source spans (RULE_MATERIAL), never guessed from an HTML tag alone.
import { sourceOf, structuralPath } from "@webwiz/adapters";
import { RULE_MATERIAL, type RuleMaterialName, type RuleMaterialSpec } from "@webwiz/content";
import type { PageBox } from "@webwiz/render";
import type { Platform } from "@webwiz/sim";
import type { LiveWord } from "./pieces";
import { sourceIntact, type RuleSourceRecord } from "./source";
import { notePreview } from "./preview";

/** FNV-1a over a string, to [0, 1): stable per element, never random (rule 3's spirit outside sim). */
const unit = (text: string): number => {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  h ^= h >>> 15; h = Math.imul(h, 0x2c1b3c6d) >>> 0; h ^= h >>> 12;
  return (h >>> 0) / 0x1_0000_0000;
};
/** B1: what a rule is made of, by its element (the same rule is always the same material), weighted. */
export const ruleMaterialOf = (selector: string): { name: RuleMaterialName; spec: RuleMaterialSpec } => {
  const all = Object.entries(RULE_MATERIAL.materials) as [RuleMaterialName, RuleMaterialSpec][];
  let at = unit(`material:${selector}`) * all.reduce((s, [, m]) => s + m.weight, 0);
  for (const [name, spec] of all) { if ((at -= spec.weight) < 0) return { name, spec }; }
  const [name, spec] = all[all.length - 1]!;
  return { name, spec };
};
/** B1: segment `i`'s weld strength, as a share of its material's: 1 ± flaw, by its place on the rule. */
export const ruleFlawOf = (selector: string, i: number, flaw: number): number => 1 + flaw * (2 * unit(`flaw:${selector}:${i}`) - 1);

/** B1: as many segments as the painted length gives, about `segmentPx` each, 2 to `maxSegments`. */
export const ruleSegmentCount = (lengthPx: number): number =>
  Math.min(RULE_MATERIAL.maxSegments, Math.max(2, Math.round(lengthPx / RULE_MATERIAL.segmentPx)));
const SPAN_UNITS = 1_000_000;
const opaque = (v: string) => /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/.test(v);
const close = (a: number, b: number) => Math.abs(a - b) <= 0.25;

/** Pure geometry helper: anchored fractions, not offsets from the moving zone. */
export const ruleSegments = (box: PageBox, zone: PageBox) => {
  // Reach any part of the line, then admit it whole or not at all. Each
  // source owns stable fractions even when the line extends outside the zone.
  if (![box.x, box.y, box.w, box.h].every(Number.isFinite) || box.w < 12 || box.h <= 0 || box.x >= zone.x + zone.w || box.x + box.w <= zone.x ||
      box.y >= zone.y + zone.h || box.y + box.h <= zone.y) return [];
  const segments: { from: number; to: number; box: PageBox }[] = [];
  const n = ruleSegmentCount(box.w);
  for (let i = 0; i < n; i++) {
    const from = Math.round(i / n * SPAN_UNITS), to = Math.round((i + 1) / n * SPAN_UNITS);
    const b = { x: box.x + box.w * from / SPAN_UNITS, y: box.y, w: box.w * (to - from) / SPAN_UNITS, h: box.h };
    segments.push({ from, to, box: b });
  }
  return segments;
};

export const measureRule = (el: Element, p: Platform, zone: PageBox, generation: number, masked: boolean, em: number): LiveWord[] => {
  notePreview("ww-preview-rules");
  const win = el.ownerDocument.defaultView;
  if (!win || p.source === undefined || p.source !== sourceOf(el) || el.closest("a, button, label, form, [contenteditable=true]")) return [];
  if (!(el instanceof win.HTMLElement)) return [];
  const cs = win.getComputedStyle(el);
  if (cs.visibility !== "visible" || cs.opacity !== "1" || cs.transform !== "none" ||
      (!masked && cs.clipPath !== "none") || cs.boxShadow !== "none" || cs.filter !== "none" || cs.borderRadius !== "0px") return [];
  const r = el.getBoundingClientRect();
  const box = { x: r.left + win.scrollX, y: r.top + win.scrollY, w: r.width, h: r.height };
  const [top, right, bottom, left] = [cs.borderTopWidth, cs.borderRightWidth, cs.borderBottomWidth, cs.borderLeftWidth].map(Number.parseFloat);
  let color: string;
  let side: "top" | "bottom" | undefined;
  if (el.localName === "hr" && !el.childNodes.length && top === 0 && right === 0 && bottom === 0 && left === 0) {
    if (el.style.getPropertyPriority("clip-path") === "important" || cs.backgroundImage !== "none" || !opaque(cs.backgroundColor)) return [];
    // Don't clip generated content of an otherwise empty rule.
    for (const pseudo of ["::before", "::after"]) {
      const content = win.getComputedStyle(el, pseudo).content;
      if (content !== "none" && content !== "normal") return [];
    }
    color = cs.backgroundColor;
  } else {
    // The gradient replaces only the existing border paint, not the element.
    // A multi-sided frame or styled border-image is deliberately unsupported.
    if (right !== 0 || left !== 0 || (!masked && cs.borderImageSource !== "none") ||
        ["border", "border-image", "border-image-source", "border-image-slice", "border-image-width", "border-image-repeat", "border-image-outset"].some((k) => el.style.getPropertyPriority(k) === "important")) return [];
    if (top! > 0 && bottom === 0 && cs.borderTopStyle === "solid") {
      side = "top"; color = cs.borderTopColor; box.h = top!;
    } else if (bottom! > 0 && top === 0 && cs.borderBottomStyle === "solid") {
      side = "bottom"; color = cs.borderBottomColor; box.y += box.h - bottom!; box.h = bottom!;
    } else return [];
    if (!opaque(color)) return [];
  }
  if (![box.x, box.y, box.w, box.h].every(Number.isFinite) || box.h < 1 || box.h > 4 || box.w < 12 ||
      !close(box.x, p.x0) || !close(box.x + box.w, p.x1) || !close(box.y, p.y)) return [];
  const selector = structuralPath(el.ownerDocument, el);
  if (!selector || selector.length > 512) return [];
  const group = `rule:${p.source}`;
  return ruleSegments(box, zone).map((seg) => {
    const source: RuleSourceRecord = { kind: "rule", el, selector, from: seg.from / SPAN_UNITS, to: seg.to / SPAN_UNITS, color, generation, ...(side ? { side, thickness: box.h } : {}) };
    return {
      key: `${group}:${seg.from}:${seg.to}`, group, interval: { block: group, start: seg.from, end: seg.to },
      // Ephemeral and never saved: rule platforms intentionally have no text anchor.
      anchor: { kind: "box", block: { fp: 0, occ: 0, sec: 0, ord: 0, quote: "" }, u: source.from, v: 0 },
      box: seg.box, ranges: [], rects: [seg.box], source, unchanged: () => sourceIntact(source, generation),
      snapshot: { kind: "word", role: "body", w: seg.box.w / em, h: seg.box.h / em },
      line: p.id,
    };
  });
};
