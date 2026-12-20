// P3 preview: only a simple, empty HR whose measured box exactly matches a
// scanner rule. No guesswork about merged borders, decorated boxes or text.
import { sourceOf, structuralPath } from "@webwiz/adapters";
import type { PageBox } from "@webwiz/render";
import type { Platform } from "@webwiz/sim";
import type { LiveWord } from "./pieces";
import { sourceIntact, type RuleSourceRecord } from "./source";

const SEGMENT_PX = 24;
const SPAN_UNITS = 1_000_000;
const opaque = (v: string) => /^rgb\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}\s*\)$/.test(v);
const close = (a: number, b: number) => Math.abs(a - b) <= 0.25;

/** Pure geometry helper: anchored fractions, not offsets from the moving zone. */
export const ruleSegments = (box: PageBox, zone: PageBox) => {
  const n = Math.ceil(box.w / SEGMENT_PX);
  if (!Number.isSafeInteger(n) || n < 1 || n > 4096) return [];
  const first = Math.max(0, Math.floor(((zone.x - box.x) / box.w) * n));
  const end = Math.min(n, Math.ceil(((zone.x + zone.w - box.x) / box.w) * n));
  const segments: { from: number; to: number; box: PageBox }[] = [];
  for (let i = first; i < end; i++) {
    const from = Math.round(i / n * SPAN_UNITS), to = Math.round((i + 1) / n * SPAN_UNITS);
    const b = { x: box.x + box.w * from / SPAN_UNITS, y: box.y, w: box.w * (to - from) / SPAN_UNITS, h: box.h };
    if (b.x >= zone.x && b.x + b.w <= zone.x + zone.w && b.y >= zone.y && b.y + b.h <= zone.y + zone.h) segments.push({ from, to, box: b });
  }
  return segments;
};

export const measureRule = (el: Element, p: Platform, zone: PageBox, generation: number, masked: boolean, em: number): LiveWord[] => {
  const win = el.ownerDocument.defaultView;
  if (!win || p.source === undefined || p.source !== sourceOf(el) || el.localName !== "hr" || el.childNodes.length || el.closest("a, button, label, form, [contenteditable=true]") || (el instanceof win.HTMLElement && el.style.getPropertyPriority("clip-path") === "important")) return [];
  const cs = win.getComputedStyle(el);
  // No pseudo content, transforms, effects or pre-existing clip on an unknown shape.
  if (cs.visibility !== "visible" || cs.opacity !== "1" || cs.transform !== "none" ||
      (!masked && cs.clipPath !== "none") || cs.backgroundImage !== "none" ||
      cs.boxShadow !== "none" || cs.filter !== "none" || cs.borderRadius !== "0px") return [];
  for (const pseudo of ["::before", "::after"]) {
    const content = win.getComputedStyle(el, pseudo).content;
    if (content !== "none" && content !== "normal") return [];
  }
  // A single flat opaque painted rectangle (the usual Wikipedia HR).
  if ([cs.borderLeftWidth, cs.borderRightWidth, cs.borderTopWidth, cs.borderBottomWidth].some((v) => Number.parseFloat(v) !== 0) || !opaque(cs.backgroundColor)) return [];
  const r = el.getBoundingClientRect();
  const box = { x: r.left + win.scrollX, y: r.top + win.scrollY, w: r.width, h: r.height };
  if (![box.x, box.y, box.w, box.h].every(Number.isFinite) || box.h < 1 || box.h > 4 || box.w < 12 ||
      !close(box.x, p.x0) || !close(box.x + box.w, p.x1) || !close(box.y, p.y)) return [];
  const selector = structuralPath(el.ownerDocument, el);
  if (!selector || selector.length > 512) return [];
  const group = `rule:${p.source}`;
  return ruleSegments(box, zone).map((seg) => {
    const source: RuleSourceRecord = { kind: "rule", el, selector, from: seg.from / SPAN_UNITS, to: seg.to / SPAN_UNITS, color: cs.backgroundColor, generation };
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
