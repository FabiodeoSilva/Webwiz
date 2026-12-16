// P3: simple horizontal paint strips. Never infer ownership of a merged
// table rule from its first cell. Match the entire rendered source exactly.
import type { StripSide } from "@webwiz/protocol";
import type { PageBox } from "@webwiz/render";
import type { Platform } from "@webwiz/sim";

export type RuleMaterial = { el: Element; side: StripSide; whole: PageBox; color: string };
export type RuleChunk = RuleMaterial & { box: PageBox; index: number };
const near = (a: number, b: number) => Math.abs(a - b) < 0.75;
const opaque = (c: string) => /^rgb\(\s*\d+[, ]+\s*\d+[, ]+\s*\d+\s*\)$/.test(c);

export const ruleMaterial = (p: Platform, el: Element | null, win: Window): RuleMaterial | null => {
  if (!el?.isConnected || p.kind !== "rule" || !p.thickness || p.thickness > 4 ||
      el.closest("a, button, input, select, textarea, form, [contenteditable], [role=button]")) return null;
  const r = el.getBoundingClientRect(), cs = win.getComputedStyle(el);
  const x = r.left + win.scrollX, y = r.top + win.scrollY;
  const h = p.thickness, w = p.x1 - p.x0;
  if (!near(x, p.x0) || !near(r.width, w) || cs.visibility !== "visible" ||
      cs.transform !== "none" || parseFloat(cs.opacity) !== 1 || cs.borderImageSource !== "none") return null;
  if ([cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomLeftRadius, cs.borderBottomRightRadius].some(v => parseFloat(v) > 0)) return null;
  const whole = { x: p.x0, y: p.y, w, h };
  const top = parseFloat(cs.borderTopWidth), bottom = parseFloat(cs.borderBottomWidth);
  // A plain HR is a single uniform strip. Do not replace gradients, dashed rules,
  // two-tone bevels or merged owners with an inaccurate rectangle.
  if (el.localName === "hr" && near(y, p.y) && near(r.height, h) && cs.backgroundImage === "none") {
    if (opaque(cs.backgroundColor) && [top, bottom, parseFloat(cs.borderLeftWidth), parseFloat(cs.borderRightWidth)].every(v => v === 0))
      return { el, side: "all", whole, color: cs.backgroundColor };
    const colors = [cs.borderTopColor, cs.borderBottomColor, cs.borderLeftColor, cs.borderRightColor];
    const widths = [top, bottom, parseFloat(cs.borderLeftWidth), parseFloat(cs.borderRightWidth)];
    const styles = [cs.borderTopStyle, cs.borderBottomStyle, cs.borderLeftStyle, cs.borderRightStyle];
    const visible = widths.flatMap((v, i) => v > 0 ? [i] : []);
    const ink = colors[visible[0] ?? 0]!;
    if (near(top + bottom, h) && opaque(ink) && visible.every(i => styles[i] === "solid" && colors[i] === ink))
      return { el, side: "all", whole, color: ink };
    return null;
  }
  if (parseFloat(cs.borderLeftWidth) > 0 || parseFloat(cs.borderRightWidth) > 0) return null;
  if (near(y, p.y) && near(top, h) && cs.borderTopStyle === "solid" && opaque(cs.borderTopColor))
    return { el, side: "top", whole, color: cs.borderTopColor };
  if (near(y + r.height - bottom, p.y) && near(bottom, h) && cs.borderBottomStyle === "solid" && opaque(cs.borderBottomColor))
    return { el, side: "bottom", whole, color: cs.borderBottomColor };
  return null;
};

/** Partition the entire strip once, anchored at its left edge. A zone change
 * never moves a fracture seam. Keep the final chunk >= half the nominal size. */
export const ruleChunks = (source: RuleMaterial, size: number, x0: number, x1: number): RuleChunk[] => {
  const count = Math.max(1, Math.round(source.whole.w / size));
  const w = source.whole.w / count;
  const out: RuleChunk[] = [];
  const start = Math.max(0, Math.floor((x0 - source.whole.x) / w));
  const end = Math.min(count, Math.ceil((x1 - source.whole.x) / w));
  for (let i = start; i < end; i++) out.push({ ...source, index: i, box: { x: source.whole.x + w * i, y: source.whole.y, w, h: source.whole.h } });
  return out;
};
