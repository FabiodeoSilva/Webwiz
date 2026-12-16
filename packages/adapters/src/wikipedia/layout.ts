// The layout scan (extension doc, Section 5.5): the article → the sim's Level.
//
// Two geometries (S1 round 1, rulings 1 and 5):
// - Visible surfaces (preset A, the default): geometry comes from what is drawn.
//   Every text line is a platform trimmed to its glyphs (Range rects, not the
//   line-height box), ending where the text ends, wherever it is (tables and
//   figures included). Replaced elements (images, video, SVG…) and block-level
//   boxes that draw a background or border around no text are solids; a visible
//   border around text becomes thin solids, one per side (table rules, the
//   infobox frame, `hr`). Thin horizontal lines (≤ 4 px tall) are then one-way
//   platforms of kind "rule", jumpable from below (ADR-023, decision 4); thin
//   vertical lines stay solids. Elements that draw nothing have no geometry. Computed
//   style is read only for block-level elements, in batches, within the scan budget.
// - Tag-based (presets B and C, a future "semantic mode"): figures, tables (the
//   infobox included) and code blocks are solids, and text inside them gets no
//   platforms; text blocks get line platforms (C) or one on each top edge (B).
// Every platform keeps { blockId, charStart, charEnd }, from normalization's spans.
// - The scan is incremental: blocks near the viewport first, within a time budget
//   per frame (≤ 2 ms, Section 9). Layout reads are grouped per block.

import { blockRef, createNormalizer, type BlockRef, type NormBlock, type TextSpan } from "@webwiz/protocol";
import type { LevelInput, PlatformDensity, PlatformInput, Rect, SolidInput } from "@webwiz/sim";
import { toNormTree } from "./dom-tree.js";

/** A box in viewport coordinates, as getClientRects() reports it. */
export type Box = { left: number; top: number; right: number; bottom: number };

/** The layout reads the scan needs; real pages use Range, tests use a fake. */
export type TextLayout<N = Node> = {
  /** One box per line fragment of a whole text node, in order. */
  fragments(node: N): Box[];
  /** The box of one character of a text node. */
  charBox(node: N, offset: number): Box | null;
  /** The line boxes of an element's contents (not its own box, which runs under floats). */
  contentBoxes(el: N): Box[];
  /** A text node's characters, to trim a line's whitespace from its ends (ADR-027, section 2); absent, no trimming. */
  text?(node: N): string;
};

/** Part of a line: a box and the normalized characters in it; `math` marks a formula (one U+FFFC, its whole box). */
export type Fragment = { box: Box; start: number; end: number; math?: boolean; cell?: number };
export type Line = { x0: number; x1: number; top: number; bottom: number; start: number; end: number };

const hasArea = (b: Box) => b.right > b.left && b.bottom > b.top;

export type Fragmenter = {
  /** Finds where the next line starts (one unit of the scan's work); true when every line is found. */
  step(): boolean;
  fragments(): Fragment[];
};

/**
 * Splits one text node into per-line fragments, one line per step, so a long
 * text node spreads over frames (ruling 4 on the week 2 report).
 * getClientRects() gives a box per line; the offset where each line starts is
 * found by binary search over character boxes. Collapsed whitespace has an empty
 * box: like the browser, it hangs on the line of the visible character before it.
 */
export const createFragmenter = <N>(layout: TextLayout<N>, span: TextSpan<N>): Fragmenter => {
  const boxes = layout.fragments(span.node).filter(hasArea);
  if (span.formula) {
    // A formula is one character (NORM_VERSION 5): one fragment, the box around its contents.
    const box = boxes.reduce<Box | null>(
      (u, b) => (u ? { left: Math.min(u.left, b.left), top: Math.min(u.top, b.top), right: Math.max(u.right, b.right), bottom: Math.max(u.bottom, b.bottom) } : b),
      null,
    );
    const one: Fragment[] = box ? [{ box, start: span.norm[0] as number, end: span.norm[1] as number, math: true }] : [];
    return { step: () => true, fragments: () => one };
  }
  const length = span.norm.length - 1;
  const starts = [0];
  if (boxes.length === 0 || length <= 0) return { step: () => true, fragments: () => [] };
  const visibleTop = (j: number): number | null => {
    const b = layout.charBox(span.node, j);
    return b && hasArea(b) ? b.top : null;
  };
  const topAt = (k: number): number => {
    const own = visibleTop(k);
    if (own !== null) return own;
    for (let j = k - 1; j >= 0 && j > k - 16; j--) {
      const top = visibleTop(j);
      if (top !== null) return top; // collapsed: on the line of the character before
    }
    for (let j = k + 1; j < length && j < k + 16; j++) {
      const top = visibleTop(j);
      if (top !== null) return top; // collapsed at the very start: on the line after
    }
    return Number.NEGATIVE_INFINITY;
  };
  return {
    step() {
      const i = starts.length;
      if (i >= boxes.length) return true;
      const lineTop = (boxes[i] as Box).top;
      // Clamped: more boxes than line starts left (bidi runs, a failed search) must not index past the span.
      let lo = Math.min(length, (starts[i - 1] as number) + 1);
      let hi = length;
      while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (topAt(mid) >= lineTop - 1) hi = mid;
        else lo = mid + 1;
      }
      starts.push(lo);
      return starts.length >= boxes.length;
    },
    fragments: () => {
      if (starts.length < boxes.length) return [];
      const text = layout.text?.(span.node);
      return boxes.flatMap((box, i) => {
        const a = starts[i] as number;
        const b = i + 1 < boxes.length ? (starts[i + 1] as number) : length;
        const ink = text === undefined ? box : inkOf(layout, span.node, text, a, b, box);
        return ink ? [{ box: ink, start: span.norm[a] as number, end: span.norm[b] as number }] : [];
      });
    },
  };
};

const SPACE_RE = /\s/;

/**
 * A line fragment's ink (ADR-027, section 2): its box without the whitespace at its
 * ends (a trailing space's box is not a surface), from the boxes of its first and
 * last non-space characters; null when it's all whitespace. Only ends that are
 * whitespace cost a read.
 */
const inkOf = <N>(layout: TextLayout<N>, node: N, text: string, a: number, b: number, box: Box): Box | null => {
  let first = a;
  while (first < b && SPACE_RE.test(text[first] ?? "")) first++;
  if (first >= b) return null;
  let last = b - 1;
  while (last > first && SPACE_RE.test(text[last] ?? "")) last--;
  if (first === a && last === b - 1) return box;
  const p = layout.charBox(node, first);
  const q = layout.charBox(node, last);
  if (!p || !q || !hasArea(p) || !hasArea(q)) return box;
  const left = Math.max(box.left, Math.min(p.left, q.left));
  const right = Math.min(box.right, Math.max(p.right, q.right));
  return right > left ? { ...box, left, right } : box;
};

/** All of a text node's line fragments at once. */
export const nodeFragments = <N>(layout: TextLayout<N>, span: TextSpan<N>): Fragment[] => {
  const f = createFragmenter(layout, span);
  while (!f.step());
  return f.fragments();
};

/**
 * Groups fragments into lines, in reading order. Walking the characters in order,
 * a fragment starts a new line when:
 * - it wraps: it begins left of the line's right end and its middle is below the
 *   line. Subscripts and stacked super/subscripts (HCO₃⁻) stick out of their line
 *   but don't wrap;
 * - or it moved far: its middle is more than one text height above or below the
 *   line, as when text continues at the head of the next column of a reference
 *   list, to the right of where it was.
 * A formula (a whole MathML element, one character) is laid out in two dimensions: a denominator
 * below and left of its numerator, an exponent raised well above the line. So a
 * formula only starts a line where wrapped text would: its middle below the
 * line's text and its left edge back at the block's start (a formula that begins
 * a wrapped line). Formulas never set the line's text height or top; a line that
 * so far holds only a formula takes them from its first text.
 * A line's top is the top of its widest text fragment: the text, not a script
 * poking above it.
 */
export const groupLines = (fragments: readonly Fragment[]): Line[] => {
  const lines: (Line & { widest: number; textTop: number; textBottom: number; hasText: boolean })[] = [];
  for (const f of [...fragments].sort((a, b) => a.start - b.start || a.box.top - b.box.top)) {
    const line = lines.at(-1);
    const width = f.box.right - f.box.left;
    const mid = (f.box.top + f.box.bottom) / 2;
    const h = line ? line.textBottom - line.textTop : 0;
    let wraps: boolean;
    if (!line) wraps = true;
    else if (f.math) wraps = line.hasText && mid > line.textBottom && f.box.left < line.x1 - 1 && f.box.left < (lines[0] as Line).x0 + h;
    else if (!line.hasText) wraps = mid > line.bottom && f.box.left < line.x1 - 1;
    else wraps = (mid > line.bottom && f.box.left < line.x1 - 1) || mid > line.textBottom + h || mid < line.textTop - h;
    if (wraps) {
      lines.push({
        x0: f.box.left,
        x1: f.box.right,
        top: f.box.top,
        bottom: f.box.bottom,
        start: f.start,
        end: f.end,
        widest: f.math ? 0 : width,
        textTop: f.box.top,
        textBottom: f.box.bottom,
        hasText: !f.math,
      });
      continue;
    }
    const open = line as NonNullable<typeof line>;
    open.x0 = Math.min(open.x0, f.box.left);
    open.x1 = Math.max(open.x1, f.box.right);
    open.bottom = Math.max(open.bottom, f.box.bottom);
    open.end = Math.max(open.end, f.end);
    if (!f.math && (!open.hasText || width > open.widest)) {
      open.widest = width;
      open.top = f.box.top;
      open.textTop = f.box.top;
      open.textBottom = f.box.bottom;
      open.hasText = true;
    }
  }
  return lines.map(({ widest: _w, textTop: _t, textBottom: _b, hasText: _h, ...line }) => line);
};

// A number per element, kept across rescans and shared by every scanner (the article's
// and the rest's): a solid's or rule's `source`, so a ledge follows its element through
// a reflow and not a stranger in its place (B2-05).
const sourceIds = new WeakMap<Element, number>();
let nextSource = 1;
const sourceOf = (el: Element | undefined): number | undefined => {
  if (!el) return undefined;
  let id = sourceIds.get(el);
  if (id === undefined) sourceIds.set(el, (id = nextSource++));
  return id;
};

export type BlockPlatformOptions = {
  blockId: number;
  textLength: number;
  density: PlatformDensity;
  /** The scroll offset when the lines were read: viewport → document coordinates. */
  scrollX: number;
  scrollY: number;
};

/**
 * A block's platforms: per line (A, C) or on its top edge (B). Characters are
 * contiguous, 0 to the block's length. B's edge spans the first line: lines below
 * may be wider, past a float the first line wraps beside, and the edge must not
 * run under the float.
 */
export const blockPlatforms = (lines: readonly Line[], o: BlockPlatformOptions): PlatformInput[] => {
  const first = lines[0];
  if (!first) return [];
  if (o.density === "B") {
    return [
      {
        x0: first.x0 + o.scrollX,
        x1: first.x1 + o.scrollX,
        y: first.top + o.scrollY,
        blockId: o.blockId,
        charStart: 0,
        charEnd: o.textLength,
        kind: "block-top",
      },
    ];
  }
  return lines.map((l, i) => ({
    x0: l.x0 + o.scrollX,
    x1: l.x1 + o.scrollX,
    y: l.top + o.scrollY,
    blockId: o.blockId,
    charStart: i === 0 ? 0 : l.start,
    charEnd: i + 1 < lines.length ? (lines[i + 1] as Line).start : o.textLength,
    kind: "line",
  }));
};

/**
 * Visible surfaces (preset A): a block's line platforms, one per run of fragments
 * on each line no more than a line's height apart, in the same table cell (`cell`).
 * Smaller gaps hold something drawn (an external-link icon, a citation marker the
 * reading skips), so they're bridged; text with a wider gap, or in another cell (a
 * table row's label and value), gets a surface each, ending where its text ends. Each
 * surface sits on the top of its widest text fragment (the glyphs' box from Range
 * rects). Characters stay contiguous: a line's surfaces split its characters in
 * reading order.
 */
export const visiblePlatforms = (lines: readonly Line[], fragments: readonly Fragment[], o: BlockPlatformOptions): PlatformInput[] => {
  const out: PlatformInput[] = [];
  lines.forEach((l, i) => {
    const next = lines[i + 1];
    const lineStart = i === 0 ? 0 : l.start;
    const lineEnd = next ? next.start : o.textLength;
    const mine = fragments.filter((f) => f.start >= l.start && (!next || f.start < next.start) && f.box.right > f.box.left);
    const gap = Math.max(4, l.bottom - l.top);
    type Piece = { x0: number; x1: number; start: number; top: number; widest: number; text: boolean; cell: number | undefined };
    const pieces: Piece[] = [];
    for (const f of [...mine].sort((a, b) => a.box.left - b.box.left)) {
      const last = pieces.at(-1);
      const w = f.box.right - f.box.left;
      if (last && f.box.left <= last.x1 + gap && last.cell === f.cell) {
        last.x1 = Math.max(last.x1, f.box.right);
        last.start = Math.min(last.start, f.start);
        if (!f.math && (!last.text || w > last.widest)) Object.assign(last, { top: f.box.top, widest: w, text: true });
      } else {
        pieces.push({ x0: f.box.left, x1: f.box.right, start: f.start, top: f.box.top, widest: f.math ? 0 : w, text: !f.math, cell: f.cell });
      }
    }
    if (pieces.length <= 1) {
      out.push({ x0: l.x0 + o.scrollX, x1: l.x1 + o.scrollX, y: l.top + o.scrollY, blockId: o.blockId, charStart: lineStart, charEnd: lineEnd, kind: "line" });
      return;
    }
    pieces.sort((a, b) => a.start - b.start || a.x0 - b.x0);
    pieces.forEach((p, j) => {
      const start = j === 0 ? lineStart : Math.max(p.start, lineStart);
      const following = pieces[j + 1];
      const end = following ? Math.max(start, Math.min(lineEnd, following.start)) : lineEnd;
      out.push({ x0: p.x0 + o.scrollX, x1: p.x1 + o.scrollX, y: p.top + o.scrollY, blockId: o.blockId, charStart: start, charEnd: end, kind: "line" });
    });
  });
  return out;
};

/**
 * Cuts a platform where solids cross it, keeping every piece at least `minPx`
 * wide (visible surfaces: a line split by an inline image keeps both sides).
 */
export const clipToSolidsAll = (p: PlatformInput, solids: readonly SolidInput[], minPx = MIN_PIECE_PX): PlatformInput[] => {
  let pieces: [number, number][] = [[p.x0, p.x1]];
  for (const s of solids) {
    if (p.y < s.y - 1 || p.y > s.y + s.h) continue;
    pieces = pieces.flatMap(([a, b]): [number, number][] =>
      b <= s.x || a >= s.x + s.w ? [[a, b]] : ([[a, Math.min(b, s.x)], [Math.max(a, s.x + s.w), b]] as [number, number][]),
    );
  }
  return pieces.filter(([a, b]) => b - a >= minPx).map(([a, b]) => ({ ...p, x0: a, x1: b }));
};

/** The narrowest piece of a cut line kept as a platform, px. */
export const MIN_PIECE_PX = 4;

/** The computed-style values the visible-surface scan reads (a CSSStyleDeclaration in the page). */
export type StyleLike = {
  display: string;
  visibility: string;
  backgroundColor: string;
  backgroundImage: string;
  borderTopStyle: string;
  borderRightStyle: string;
  borderBottomStyle: string;
  borderLeftStyle: string;
  borderTopWidth: string;
  borderRightWidth: string;
  borderBottomWidth: string;
  borderLeftWidth: string;
  borderTopColor: string;
  borderRightColor: string;
  borderBottomColor: string;
  borderLeftColor: string;
};

/** What a block-level box draws: a background, and the width of each visible border side (0 when none). */
export type Drawn = { background: boolean; top: number; right: number; bottom: number; left: number };

/** A computed color as red, green, blue (0-255) and alpha (0-1). */
export type Rgba = { r: number; g: number; b: number; a: number };
export const WHITE: Rgba = { r: 255, g: 255, b: 255, a: 1 };

/** A computed color (`rgb(…)`, `rgba(…)`, `transparent`); anything else reads as opaque black. */
export const parseColor = (color: string): Rgba => {
  if (color === "transparent" || color === "") return { r: 0, g: 0, b: 0, a: 0 };
  const m = /rgba?\(([^)]*)\)/.exec(color);
  if (!m) return { r: 0, g: 0, b: 0, a: 1 };
  const [r = 0, g = 0, b = 0, a = 1] = (m[1] as string)
    .split(/[\s,/]+/)
    .filter(Boolean)
    .map((x) => Number.parseFloat(x));
  return { r, g, b, a };
};

/** A color painted over an opaque one. */
export const over = (top: Rgba, base: Rgba): Rgba => ({
  r: top.r * top.a + base.r * (1 - top.a),
  g: top.g * top.a + base.g * (1 - top.a),
  b: top.b * top.a + base.b * (1 - top.a),
  a: 1,
});

/** Below this alpha a color draws nothing (ADR-027, section 2). */
export const MIN_ALPHA = 0.1;
/** The least visible difference: the largest channel difference, after painting over the background, in 0-255 (#f8f9fa on white is 7). */
export const MIN_CONTRAST = 3;

/** Whether a color shows against an opaque background behind it (ADR-027, section 2). */
export const contrasts = (color: Rgba, behind: Rgba): boolean => {
  if (color.a <= MIN_ALPHA) return false;
  const c = over(color, behind);
  return Math.max(Math.abs(c.r - behind.r), Math.abs(c.g - behind.g), Math.abs(c.b - behind.b)) >= MIN_CONTRAST;
};

/** Whether a display value lays out a block-level box (not inline, not none, not contents). */
export const isBlockLevel = (display: string): boolean => display !== "none" && display !== "contents" && !display.startsWith("inline") && display !== "";

/**
 * What a block-level box draws, from its computed style and the opaque color behind
 * it (the nearest ancestor that draws a background, else the page's; ADR-027,
 * section 2). A background counts when it's an image, or a color that contrasts
 * with what's behind it (a white box on a white page draws nothing); a border side
 * counts when its style and width show and its color contrasts with the background
 * on both sides of it: behind the box, and the box's own.
 */
export const drawnBy = (cs: StyleLike, behind: Rgba = WHITE): Drawn | null => {
  if (!isBlockLevel(cs.display) || cs.visibility === "hidden" || cs.visibility === "collapse") return null;
  const fill = parseColor(cs.backgroundColor);
  const inside = fill.a > 0 ? over(fill, behind) : behind;
  const side = (style: string, width: string, color: string) => {
    if (style === "none" || style === "hidden") return 0;
    const c = parseColor(color);
    return contrasts(c, behind) && contrasts(c, inside) ? Math.max(0, Number.parseFloat(width) || 0) : 0;
  };
  return {
    background: cs.backgroundImage !== "none" && cs.backgroundImage !== "" ? true : contrasts(fill, behind),
    top: side(cs.borderTopStyle, cs.borderTopWidth, cs.borderTopColor),
    right: side(cs.borderRightStyle, cs.borderRightWidth, cs.borderRightColor),
    bottom: side(cs.borderBottomStyle, cs.borderBottomWidth, cs.borderBottomColor),
    left: side(cs.borderLeftStyle, cs.borderLeftWidth, cs.borderLeftColor),
  };
};

/** A rule's box for owner lookups: along its top edge, no height. */
export const ruleBox = (p: { x0: number; x1: number; y: number }) => ({ x: p.x0, y: p.y, w: p.x1 - p.x0, h: 0 });

/** A drawn line this thin or thinner is a rule (ADR-023, decision 4), px. */
export const RULE_MAX_PX = 4;

/**
 * Splits the merged solids: thin horizontal lines (≤ RULE_MAX_PX tall, wider than
 * tall) become one-way "rule" platforms along their top edge; the rest stay solids.
 */
export const rulesOf = (solids: readonly SolidInput[], adopt?: (rule: PlatformInput, from: SolidInput) => void): { platforms: PlatformInput[]; solids: SolidInput[] } => {
  const platforms: PlatformInput[] = [];
  const rest: SolidInput[] = [];
  for (const s of solids) {
    if (s.h <= RULE_MAX_PX && s.w > s.h) {
      const rule: PlatformInput = { x0: s.x, x1: s.x + s.w, y: s.y, blockId: -1, charStart: 0, charEnd: 0, kind: "rule" };
      platforms.push(rule);
      adopt?.(rule, s);
    } else rest.push(s);
  }
  return { platforms, solids: rest };
};

/** Thin solids are at least this thick, px. */
const MIN_THICKNESS_PX = 1;

/**
 * A drawn box's solids (document px): around no text, the whole box when it draws
 * anything; around text, a thin solid per visible border side (the text inside
 * keeps its own lines).
 */
export const boxSolids = (r: Box, drawn: Drawn, hasText: boolean): SolidInput[] => {
  const w = r.right - r.left;
  const h = r.bottom - r.top;
  if (!(w > 0 && h > 0)) return [];
  const any = drawn.background || drawn.top > 0 || drawn.right > 0 || drawn.bottom > 0 || drawn.left > 0;
  if (!any) return [];
  if (!hasText) return [{ x: r.left, y: r.top, w, h, blockId: -1 }];
  const t = (v: number) => Math.max(MIN_THICKNESS_PX, v);
  const out: SolidInput[] = [];
  if (drawn.top > 0) out.push({ x: r.left, y: r.top, w, h: t(drawn.top), blockId: -1 });
  if (drawn.bottom > 0) out.push({ x: r.left, y: r.bottom - t(drawn.bottom), w, h: t(drawn.bottom), blockId: -1 });
  if (drawn.left > 0) out.push({ x: r.left, y: r.top, w: t(drawn.left), h, blockId: -1 });
  if (drawn.right > 0) out.push({ x: r.right - t(drawn.right), y: r.top, w: t(drawn.right), h, blockId: -1 });
  return out;
};

/**
 * Joins thin solids that continue one another (collapsed table borders drawn cell
 * by cell): same thickness, on the same line, touching or overlapping. Exact
 * duplicates go. Others are kept as they are, in order.
 */
export const mergeThinSolids = (solids: readonly SolidInput[], thin = 4, adopt?: (made: SolidInput, from: SolidInput) => void): SolidInput[] => {
  const r = (v: number) => Math.round(v * 2) / 2;
  const rest: SolidInput[] = [];
  const rows = new Map<string, SolidInput[]>();
  const cols = new Map<string, SolidInput[]>();
  const seen = new Set<string>();
  for (const s of solids) {
    const key = `${r(s.x)},${r(s.y)},${r(s.w)},${r(s.h)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (s.h <= thin && s.w > s.h) rows.set(`${r(s.y)},${r(s.h)}`, [...(rows.get(`${r(s.y)},${r(s.h)}`) ?? []), s]);
    else if (s.w <= thin && s.h > s.w) cols.set(`${r(s.x)},${r(s.w)}`, [...(cols.get(`${r(s.x)},${r(s.w)}`) ?? []), s]);
    else rest.push(s);
  }
  const join = (group: SolidInput[], start: (s: SolidInput) => number, length: (s: SolidInput) => number, make: (s: SolidInput, a: number, b: number) => SolidInput) => {
    const sorted = [...group].sort((a, b) => start(a) - start(b));
    const out: SolidInput[] = [];
    let cur = sorted[0] as SolidInput;
    let a = start(cur);
    let b = a + length(cur);
    for (const s of sorted.slice(1)) {
      if (start(s) <= b + 0.5) b = Math.max(b, start(s) + length(s));
      else {
        out.push(make(cur, a, b));
        cur = s;
        a = start(s);
        b = a + length(s);
      }
    }
    out.push(make(cur, a, b));
    if (adopt) for (const m of out) adopt(m, sorted.find((s) => start(s) === start(m)) ?? cur);
    return out;
  };
  for (const g of rows.values()) rest.push(...join(g, (s) => s.x, (s) => s.w, (s, a, b) => ({ ...s, x: a, w: b - a })));
  for (const g of cols.values()) rest.push(...join(g, (s) => s.y, (s) => s.h, (s, a, b) => ({ ...s, y: a, h: b - a })));
  return rest;
};

/**
 * Cuts a platform where a solid crosses it, keeping the widest piece (none if
 * the solid covers it). Line boxes never run under a float, but a fallback
 * block's boxes can; the wizard must never stand inside a solid.
 */
export const clipToSolids = (p: PlatformInput, solids: readonly SolidInput[]): PlatformInput | null => {
  let pieces: [number, number][] = [[p.x0, p.x1]];
  for (const s of solids) {
    if (p.y < s.y - 1 || p.y > s.y + s.h) continue;
    pieces = pieces.flatMap(([a, b]): [number, number][] =>
      b <= s.x || a >= s.x + s.w ? [[a, b]] : ([[a, Math.min(b, s.x)], [Math.max(a, s.x + s.w), b]] as [number, number][]).filter(([l, r]) => r - l >= 1),
    );
  }
  const widest = pieces.sort((m, n) => n[1] - n[0] - (m[1] - m[0]))[0];
  return widest ? { ...p, x0: widest[0], x1: widest[1] } : null;
};

/** The real layout reads, through one reused Range: viewport coordinates, or document ones given the window. */
export const domTextLayout = (doc: Document, win?: Window): TextLayout<Node> => {
  const range = doc.createRange();
  const toBox = (r: DOMRect): Box => {
    const x = win ? win.scrollX : 0;
    const y = win ? win.scrollY : 0;
    return { left: r.left + x, top: r.top + y, right: r.right + x, bottom: r.bottom + y };
  };
  return {
    fragments: (node) => {
      range.selectNodeContents(node);
      return Array.from(range.getClientRects(), toBox);
    },
    contentBoxes: (el) => {
      range.selectNodeContents(el);
      return Array.from(range.getClientRects(), toBox);
    },
    text: (node) => node.nodeValue ?? "",
    charBox: (node, offset) => {
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      return toBox(range.getBoundingClientRect());
    },
  };
};

/** Elements the tag-based geometry (presets B and C) makes solids (the outermost of nested ones). */
export const SOLID_SELECTOR = "figure, table, pre";

/** Replaced elements: always solids in the visible-surface geometry (an `svg` only at its outermost). */
export const REPLACED_SELECTOR = "img, video, canvas, iframe, object, embed, audio, svg";
/** Elements whose box is block-level by default: the candidates whose computed style is read. */
export const BOX_SELECTOR =
  "div, p, section, article, aside, header, footer, nav, main, figure, figcaption, blockquote, pre, hr, ul, ol, dl, dd, dt, li, table, caption, thead, tbody, tfoot, tr, td, th, h1, h2, h3, h4, h5, h6, center, details, summary, fieldset, form, address";
/**
 * Candidates read per unit of work: one, its measured cost (ADR-024, decision 6;
 * it was eight, which made the boxes pass look eight times cheaper than it is).
 */
const BOX_BATCH = 1;
/** Elements looked at per unit while collecting the candidates (by tag name, no style read). */
const BOX_WALK = 1024;
const BOX_TAGS = new Set(`${REPLACED_SELECTOR}, ${BOX_SELECTOR}`.split(", "));

export type GeometryMode = "visible" | "semantic";
/** Which geometry a preset uses (S1 round 1, rulings 1 and 5): A visible surfaces; B and C tag-based. */
export const geometryOf = (density: PlatformDensity): GeometryMode => (density === "A" ? "visible" : "semantic");

export type ScannerOptions = {
  doc: Document;
  win: Window;
  root: Element;
  density: PlatformDensity;
  /** A clock for the per-frame budget (performance.now in the page). */
  now: () => number;
  layout?: TextLayout<Node>;
  /** An element under `root` left out, with everything in it (the article, which has its own scanner; ADR-024, decision 6). */
  skip?: Element;
  /** Added to every block's index in the platforms' `blockId`, so two scanners' blocks never share one. */
  blockBase?: number;
  /**
   * Skip text and boxes whose computed visibility is `hidden` or `collapse` (one counted style read each): the page
   * around the article has laid-out hidden menus (Vector's tools menu) that must not become surfaces.
   */
  visibleOnly?: boolean;
};

export type Scanner = {
  /**
   * Scans until the budget runs out, in units of one line (or one block's text,
   * one solid, one block's position); a unit started in time may finish past it.
   * Stops sooner once `enough` is true (asked after each unit that moved band()): before playable,
   * the work counted is then the work needed, not whatever fits in the frame
   * (ADR-019 amendment 1: work is counted the same on every machine).
   * True once every block is scanned.
   */
  step(budgetMs: number, phase?: "loading" | "playing", enough?: () => boolean): boolean;
  /** What the last step did (ADR-017 and its amendment 1): units (for information), layout reads and elements walked. */
  readonly lastWork: { units: number; layoutReads: number; elementsWalked: number };
  /** The level as scanned so far. */
  levelInput(): LevelInput;
  /** Switches preset and rescans every block (the S1 tuning panel). */
  setDensity(density: PlatformDensity): void;
  /** Re-measures everything, nearest the viewport first (layout changed); the text is kept. */
  rescan(): void;
  /**
   * Where to scan next: blocks nearest this height (document px) go first
   * (ruling 3 on the week 2 report: the frontier stays ahead of the wizard).
   * Before any call, the viewport's middle.
   */
  setFocus(y: number): void;
  /**
   * The span around the focus where every block is measured, in document px
   * (open ends: -Infinity, Infinity); null until the blocks are placed.
   */
  band(): { top: number; bottom: number } | null;
  /** Platforms of the blocks finished since the last call, for a level that grows. */
  takeNew(): PlatformInput[];
  readonly density: PlatformDensity;
  /** The geometry the preset uses. */
  readonly geometry: GeometryMode;
  /** The element a solid of the level was made from (by its box), or null. */
  solidOwner(box: { x: number; y: number; w: number; h: number }): Element | null;
  /** Blocks scanned of all (0 of 0 while the text is still being read), and the longest step so far. */
  readonly progress: { scanned: number; total: number; maxStepMs: number };
  /** The BlockRef of a platform's blockId (S12: positions from the level, no layout read); null for none of ours or before the text is read. */
  blockRefOf(blockId: number): BlockRef | null;
  /** The blockId of a block named by its text hash and copy, in the text as read now; null when there's none. */
  blockIdOf(ref: BlockRef): number | null;
  /** The element a block came from (M2 G1: a run's positions outside the article); null before the text is read. */
  elementOfBlock(blockId: number): Element | null;
  /** The blockId of the block read from `el`, or null. */
  blockIdOfElement(el: Element): number | null;
};

type Job = { block: NormBlock<Node>; span: number; fragmenter: Fragmenter | null; fragments: Fragment[] };

/**
 * The scan, as one queue of small units of work (extension doc, Section 5.5;
 * ruling 4 on the week 2 report): read the text a block at a time (resumable
 * normalization over a lazily converted tree); find the solids, one element at a
 * time; place the text blocks, one at a time, then sort them nearest the
 * viewport first; then measure, one line at a time. Every read is turned into
 * document coordinates when it's taken, so a scroll between frames can't shift
 * half a block.
 */
/** Whether a computed transform rotates or skews (a translation or scale keeps a box a box). */
export const skews = (transform: string): boolean => {
  const m = /^matrix(3d)?\(([^)]*)\)$/.exec(transform);
  if (!m) return false;
  const v = (m[2] as string).split(",").map((x) => Number.parseFloat(x));
  const [b, c] = m[1] ? [v[1], v[4]] : [v[1], v[2]];
  return Math.abs(b ?? 0) > 1e-6 || Math.abs(c ?? 0) > 1e-6;
};

/** Points of the viewport where the scan looks for fixed or sticky covers: a handful of hit tests per scan. */
const COVER_GRID_X = 4;
const COVER_GRID_Y = 4;

/** Inside a rectangle, with a pixel's slack. */
const within = (x0: number, y0: number, x1: number, y1: number, c: Rect) => x0 >= c.x - 1 && x1 <= c.x + c.w + 1 && y0 >= c.y - 1 && y1 <= c.y + c.h + 1;

/**
 * A level without the surfaces fully under an opaque fixed or sticky element, with
 * those covers on it so an end under one isn't a ledge (ADR-027, section 2).
 */
export const uncovered = (input: LevelInput, covers: readonly Rect[]): LevelInput =>
  covers.length === 0
    ? input
    : {
        ...input,
        platforms: input.platforms.filter((p) => !covers.some((c) => within(p.x0, p.y, p.x1, p.y, c))),
        solids: input.solids.filter((s) => !covers.some((c) => within(s.x, s.y, s.x + s.w, s.y + s.h, c))),
        covers,
      };

export const createScanner = (o: ScannerOptions): Scanner => {
  const toDoc = (b: Box): Box => ({
    left: b.left + o.win.scrollX,
    right: b.right + o.win.scrollX,
    top: b.top + o.win.scrollY,
    bottom: b.bottom + o.win.scrollY,
  });
  const given = o.layout;
  const raw: TextLayout<Node> = given
    ? {
        fragments: (node) => given.fragments(node).map(toDoc),
        charBox: (node, offset) => {
          const b = given.charBox(node, offset);
          return b && toDoc(b);
        },
        contentBoxes: (el) => given.contentBoxes(el).map(toDoc),
        ...(given.text ? { text: (node: Node) => (given.text as (n: Node) => string)(node) } : {}),
      }
    : domTextLayout(o.doc, o.win); // document coordinates straight from each read
  let layoutReads = 0; // ADR-017's work counter: every read of the page's layout
  const layout: TextLayout<Node> = {
    fragments: (node) => {
      layoutReads++;
      return raw.fragments(node);
    },
    charBox: (node, offset) => {
      layoutReads++;
      return raw.charBox(node, offset);
    },
    contentBoxes: (el) => {
      layoutReads++;
      return raw.contentBoxes(el);
    },
  };
  const normalizer = createNormalizer(toNormTree(o.root, o.skip ?? null), { spans: true });
  /** blockId → block and BlockRef, and text hash and copy → blockId: built on first use, from the text as read. */
  let refs: { count: number; byIndex: Map<number, NormBlock<Node>>; made: Map<number, BlockRef>; byKey: Map<string, number> | null } | null = null;
  const refIndex = () => {
    if (!normalizer.done) return null;
    const blocks = normalizer.blocks() as NormBlock<Node>[];
    if (refs?.count !== blocks.length) refs = { count: blocks.length, byIndex: new Map(blocks.map((b) => [b.index, b])), made: new Map(), byKey: null };
    return refs;
  };
  const blockRefOf = (blockId: number): BlockRef | null => {
    const index = blockId - (o.blockBase ?? 0);
    const r = index >= 0 ? refIndex() : null;
    const block = r?.byIndex.get(index);
    if (!r || !block) return null;
    let ref = r.made.get(index);
    if (!ref) r.made.set(index, (ref = blockRef(block)));
    return ref;
  };
  const blockIdOf = (ref: BlockRef): number | null => {
    const r = refIndex();
    if (!r) return null;
    r.byKey ??= new Map([...r.byIndex.values()].map((b) => [`${blockRef(b).fp}:${b.occ}`, b.index]));
    const index = r.byKey.get(`${ref.fp}:${ref.occ}`);
    return index === undefined ? null : index + (o.blockBase ?? 0);
  };
  const elementOfBlock = (blockId: number): Element | null => {
    const index = blockId - (o.blockBase ?? 0);
    return ((index >= 0 ? refIndex()?.byIndex.get(index)?.el : undefined) as Element | undefined) ?? null;
  };
  /** Element → blockId, built once per reading of the text. */
  let byElement: { of: object; map: Map<Element, number> } | null = null;
  const blockIdOfElement = (el: Element): number | null => {
    const r = refIndex();
    if (!r) return null;
    if (byElement?.of !== r) byElement = { of: r, map: new Map([...r.byIndex.values()].map((b) => [b.el as Element, b.index + (o.blockBase ?? 0)])) };
    return byElement.map.get(el) ?? null;
  };
  const skipped = (el: Element) => o.skip !== undefined && o.skip.contains(el);
  const invisible = (el: Element): boolean => {
    if (!o.visibleOnly) return false;
    layoutReads++; // a computed style, counted like the boxes pass's
    const v = o.win.getComputedStyle(el).visibility;
    return v === "hidden" || v === "collapse";
  };
  const elementOf = (b: NormBlock<Node>) => b.el as Element;
  const inSolid = (el: Element) => {
    if (geometryOf(density) === "visible") return false; // text has its own lines wherever it is
    const solid = el.closest(SOLID_SELECTOR);
    return solid !== null && o.root.contains(solid);
  };
  /** A number for the table cell a text node is in (visible surfaces split lines between cells). */
  const cells = new WeakMap<Element, number>();
  let nextCell = 0;
  const cellOf = (node: Node): number | undefined => {
    const el = (node.nodeType === 1 ? (node as Element) : node.parentElement)?.closest("td, th");
    if (!el) return undefined;
    let n = cells.get(el);
    if (n === undefined) cells.set(el, (n = nextCell++));
    return n;
  };
  /** The solids' elements, by box (rounded to half pixels). */
  const owners = new Map<string, Element>();
  const sourced = (s: SolidInput): SolidInput => {
    const source = sourceOf(owners.get(boxKey(s)));
    return source === undefined ? s : { ...s, source };
  };
  const boxKey = (b: { x: number; y: number; w: number; h: number }) =>
    `${Math.round(b.x * 2) / 2},${Math.round(b.y * 2) / 2},${Math.round(b.w * 2) / 2},${Math.round(b.h * 2) / 2}`;
  const addSolid = (solid: SolidInput, el: Element) => {
    if (transformedOf(el)) solid.transformed = true;
    solids.push(solid);
    if (!owners.has(boxKey(solid))) owners.set(boxKey(solid), el);
    merged = null;
  };
  let merged: { platforms: PlatformInput[]; solids: SolidInput[] } | null = null;
  const pageSize = () => ({ width: o.doc.documentElement.scrollWidth, height: o.doc.documentElement.scrollHeight, contentEmPx: contentEmPx() });
  let pageWidth = Number.POSITIVE_INFINITY;
  /** What each element shows (its background over what's behind it), per scan (ADR-027, section 2). */
  let fills = new WeakMap<Element, Rgba>();
  const fillOf = (el: Element): Rgba => {
    const known = fills.get(el);
    if (known) return known;
    layoutReads++; // a computed style
    const own = parseColor(o.win.getComputedStyle(el).backgroundColor);
    const base = behindOf(el);
    const fill = own.a > 0 ? over(own, base) : base;
    fills.set(el, fill);
    return fill;
  };
  /** The opaque color behind an element: its nearest ancestor's that draws a background, else white. */
  const behindOf = (el: Element): Rgba => (el.parentElement ? fillOf(el.parentElement) : WHITE);
  /** Whether an element is under a rotation or skew, its own or an ancestor's (ADR-027, section 2), per scan. */
  let turned = new WeakMap<Element, boolean>();
  const transformedOf = (el: Element | null | undefined): boolean => {
    if (!el) return false;
    const known = turned.get(el);
    if (known !== undefined) return known;
    layoutReads++;
    const own = skews(o.win.getComputedStyle(el).transform);
    const result = own || transformedOf(el.parentElement);
    turned.set(el, result);
    return result;
  };
  /** Opaque fixed or sticky elements over the viewport at scan time (ADR-027, section 2), in document px. */
  let covers: Rect[] = [];
  const coversOf = (): Rect[] => {
    const found: Rect[] = [];
    const seen = new Set<Element>();
    const at = o.doc.elementsFromPoint?.bind(o.doc);
    if (!at) return found;
    for (let i = 0; i < COVER_GRID_X; i++) {
      for (let j = 0; j < COVER_GRID_Y; j++) {
        layoutReads++;
        const top = at(((i + 0.5) * o.win.innerWidth) / COVER_GRID_X, ((j + 0.5) * o.win.innerHeight) / COVER_GRID_Y).find((e) => !(o.skip && o.skip.contains(e)));
        for (let el: Element | null | undefined = top, k = 0; el && el !== o.doc.body && k < 8; el = el.parentElement, k++) {
          if (seen.has(el)) break;
          seen.add(el);
          const cs = o.win.getComputedStyle(el);
          if (cs.position !== "fixed" && cs.position !== "sticky") continue;
          if (parseColor(cs.backgroundColor).a < 0.9) break; // see-through: covers nothing
          const r = toDoc(el.getBoundingClientRect());
          if (r.right > r.left && r.bottom > r.top) found.push({ x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top });
          break;
        }
      }
    }
    return found;
  };
  /** Whether an element holds visible text (stops at the first non-blank text node). */
  const holdsText = (el: Element): boolean => {
    const walker = o.doc.createTreeWalker(el, 4 /* NodeFilter.SHOW_TEXT */);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) if ((n.nodeValue ?? "").trim() !== "") return true;
    return false;
  };

  let density = o.density;
  let textBlocks: NormBlock<Node>[] = []; // blocks with text, once it's read
  let candidates: NormBlock<Node>[] | null = null; // of those, the ones outside solids, once placed
  let kept: NormBlock<Node>[] = [];
  let solidElements: Element[] | null = null;
  /** Visible surfaces: the boxes to read (replaced elements and block-level candidates), in document order. */
  let boxElements: Element[] | null = null;
  /** The walk collecting boxElements: the next element to look at, and the candidates so far. */
  let boxWalk: { next: Element | null; found: Element[] } | null = null;
  /** The element after el in document order within the root, into its children or past them. */
  const nextElement = (el: Element, into: boolean): Element | null => {
    if (into && el.firstElementChild) return el.firstElementChild;
    for (let e: Element | null = el; e && e !== o.root; e = e.parentElement) if (e.nextElementSibling) return e.nextElementSibling;
    return null;
  };
  let boxCursor = 0;
  let solids: SolidInput[] = [];
  let solidCursor = 0;
  let placeCursor = 0;
  const rects = new Map<NormBlock<Node>, { top: number; bottom: number; left: number; right: number }>();
  /** A layout rescan keeps what it measured before: a block whose box hasn't moved keeps its platforms. */
  let previous = new Map<number, { rect: { top: number; bottom: number; left: number; right: number }; platforms: PlatformInput[] }>();
  const reused = new Set<NormBlock<Node>>();
  const same = (a: { top: number; bottom: number; left: number; right: number }, b: typeof a) =>
    Math.abs(a.top - b.top) < 0.5 && Math.abs(a.bottom - b.bottom) < 0.5 && Math.abs(a.left - b.left) < 0.5 && Math.abs(a.right - b.right) < 0.5;
  let focusY: number | null = null;
  let fresh: PlatformInput[] = [];
  /** How far a block is from the focus: 0 if it spans it. */
  const distance = (b: NormBlock<Node>, f: number) => {
    const r = rects.get(b) as { top: number; bottom: number };
    return r.bottom < f ? f - r.bottom : r.top > f ? r.top - f : 0;
  };
  const sortQueue = () => {
    if (queue === null) return;
    const f = focusY ?? o.win.scrollY + o.win.innerHeight / 2;
    queue.sort((a, b) => distance(a, f) - distance(b, f));
  };
  let queue: NormBlock<Node>[] | null = null; // blocks left to measure, nearest the viewport first
  let job: Job | null = null;
  /** Counts the events that can change band(): the queue placed, a block finished. */
  let bandChanges = 0;
  const platforms = new Map<number, PlatformInput[]>();
  let maxStepMs = 0;

  const startMeasuring = () => {
    solidElements = null;
    boxElements = null;
    boxWalk = null;
    boxCursor = 0;
    owners.clear();
    merged = null;
    solids = [];
    solidCursor = 0;
    placeCursor = 0;
    kept = [];
    reused.clear();
    rects.clear();
    fresh = [];
    queue = null;
    job = null;
    platforms.clear();
  };

  const finishBlock = (b: NormBlock<Node>, fragments: Fragment[]) => {
    let useDensity = density;
    let parts = fragments;
    if (!b.spans) {
      // No exact character map (NFC would change the text): a top-edge platform only.
      parts = layout
        .contentBoxes(elementOf(b))
        .filter(hasArea)
        .map((box) => ({ box, start: 0, end: b.text.length }));
      useDensity = "B";
    }
    const options = { blockId: (o.blockBase ?? 0) + b.index, textLength: b.text.length, density: useDensity, scrollX: 0, scrollY: 0 };
    const found = geometryOf(density) === "visible" && b.spans ? visiblePlatforms(groupLines(parts), parts, options) : blockPlatforms(groupLines(parts), options);
    const clipped =
      geometryOf(density) === "visible"
        ? found.filter((p) => p.x1 > 0 && p.x0 < pageWidth).flatMap((p) => clipToSolidsAll(p, solids)) // text placed off the page isn't drawn
        : found.flatMap((p) => clipToSolids(p, solids) ?? []);
    platforms.set(b.index, clipped);
    fresh.push(...clipped);
  };

  /** One unit of work; false once there's none left. */
  const unit = (): boolean => {
    if (!normalizer.done) {
      if (normalizer.step(() => true)) {
        textBlocks = (normalizer.blocks() as NormBlock<Node>[]).filter((b) => b.kind !== "figure" && b.text !== "");
      }
      return true;
    }
    if (geometryOf(density) === "visible") {
      if (boxElements === null) {
        // Collected in slices of BOX_WALK elements: one query over a long page took 6-18 ms in a single unit.
        if (boxWalk === null) boxWalk = { next: o.root.firstElementChild, found: [] };
        for (let n = 0; n < BOX_WALK && boxWalk.next; n++) {
          const el: Element = boxWalk.next;
          const enter = el !== o.skip && el.localName !== "svg"; // nothing inside an svg, or in the skipped subtree
          if (el !== o.skip && BOX_TAGS.has(el.localName)) boxWalk.found.push(el);
          boxWalk.next = nextElement(el, enter);
        }
        if (boxWalk.next) return true;
        boxElements = boxWalk.found;
        boxWalk = null;
        layoutReads += 2;
        fills = new WeakMap();
        turned = new WeakMap();
        covers = coversOf();
        pageWidth = Math.max(o.doc.documentElement.scrollWidth, o.win.innerWidth); // the wider: the page may be narrower than the view
        return true;
      }
      if (boxCursor < boxElements.length) {
        const end = Math.min(boxElements.length, boxCursor + BOX_BATCH);
        for (; boxCursor < end; boxCursor++) {
          const el = boxElements[boxCursor] as Element;
          if (el.closest("svg") && el.localName !== "svg") continue;
          if (invisible(el)) continue;
          if (el.matches(REPLACED_SELECTOR)) {
            layoutReads++;
            const r = toDoc(el.getBoundingClientRect());
            if (r.right > r.left && r.bottom > r.top) addSolid({ x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top, blockId: -1 }, el);
            continue;
          }
          layoutReads++; // the computed style (style, not layout, but counted as a read of the page)
          const drawn = drawnBy(o.win.getComputedStyle(el) as unknown as StyleLike, behindOf(el));
          if (!drawn || !(drawn.background || drawn.top || drawn.right || drawn.bottom || drawn.left)) continue;
          layoutReads++;
          for (const solid of boxSolids(toDoc(el.getBoundingClientRect()), drawn, holdsText(el))) addSolid(solid, el);
        }
        return true;
      }
    } else {
      if (solidElements === null) {
        solidElements = Array.from(o.root.querySelectorAll(SOLID_SELECTOR)).filter((el) => !el.parentElement?.closest(SOLID_SELECTOR) && !skipped(el));
        return true;
      }
      if (solidCursor < solidElements.length) {
        layoutReads++;
        const el = solidElements[solidCursor++] as Element;
        if (invisible(el)) return true;
        const r = toDoc(el.getBoundingClientRect());
        if (r.right > r.left && r.bottom > r.top) addSolid({ x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top, blockId: -1 }, el);
        return true;
      }
    }
    if (placeCursor < textBlocks.length) {
      const b = textBlocks[placeCursor++] as NormBlock<Node>;
      if (inSolid(elementOf(b))) return true; // text inside figures, tables and code gets no platforms
      if (invisible(elementOf(b))) return true; // laid out but not shown: no surfaces
      layoutReads++;
      const r = elementOf(b).getBoundingClientRect();
      const rect = { top: r.top + o.win.scrollY, bottom: r.bottom + o.win.scrollY, left: r.left + o.win.scrollX, right: r.right + o.win.scrollX };
      rects.set(b, rect);
      const before = previous.get(b.index);
      if (before && same(before.rect, rect)) {
        platforms.set(b.index, before.platforms); // unchanged: no need to measure its lines again
        fresh.push(...before.platforms);
        reused.add(b);
      }
      kept.push(b);
      return true;
    }
    if (queue === null) {
      candidates = kept;
      queue = kept.filter((b) => !reused.has(b));
      previous = new Map();
      sortQueue();
      bandChanges++;
      return true;
    }
    if (job === null) {
      const next = queue.shift();
      if (!next) return false;
      job = { block: next, span: 0, fragmenter: null, fragments: [] };
    }
    const spans = job.block.spans ?? [];
    if (job.span >= spans.length) {
      finishBlock(job.block, job.fragments);
      job = null;
      bandChanges++;
      return true;
    }
    if (job.fragmenter === null) {
      job.fragmenter = createFragmenter(layout, spans[job.span] as TextSpan<Node>); // reads the node's line boxes
      return true;
    }
    if (job.fragmenter.step()) {
      const cell = cellOf((spans[job.span] as TextSpan<Node>).node);
      for (const f of job.fragmenter.fragments()) job.fragments.push(cell === undefined ? f : { ...f, cell });
      job.fragmenter = null;
      job.span++;
    }
    return true;
  };

  const contentEmPx = () => {
    const p = o.root.querySelector("p");
    const size = p ? Number.parseFloat(o.win.getComputedStyle(p).fontSize) : Number.NaN;
    return Number.isFinite(size) && size > 0 ? size : 14;
  };

  const finished = () => normalizer.done && queue !== null && queue.length === 0 && job === null;

  // Planning each frame (ruling 4 on the week 2 report; ruling 2 on the week 3
  // report). A frame ends when the next unit wouldn't fit before its plan:
  // - during play, a fixed 1.5 ms of the 2 ms budget. (It used to shrink by the
  //   largest pause seen, to keep a single frame under 2x the budget; on a slow
  //   machine that went below zero, every frame ran one unit, and the first scan of
  //   Photosynthesis took 18-44 s instead of ~1 s at a 4x CPU slowdown.)
  // - before playable, the budget minus a reserve for pauses: while the text is
  //   read, a minor garbage collection lands in about every other frame, so frames
  //   keep the largest recent one in reserve (at most half the budget).
  // The page's clock ticks in 0.1 ms steps. The first unit of a frame always runs,
  // so the scan always moves.
  const TICK_MS = 0.1;
  const PLAY_PLAN_MS = 1.5;
  let typicalMs = TICK_MS;
  let pausedShare = 0.5; // how often a frame holds a pause (a unit over 0.8 ms and 5x the typical one)
  let spikeMs = 2.5; // until measured: about the largest minor collection seen while reading the text
  let pauseMs = 2.5; // the largest pause this session, fading slowly
  // Work counters (ADR-017): what the scan itself did in the last frame, the same on
  // every machine; the hard per-frame check counts these, not time.
  let lastWork = { units: 0, layoutReads: 0, elementsWalked: 0 };

  return {
    step: (budgetMs, phase = "loading", enough) => {
      const start = o.now();
      const reserve = Math.min(pausedShare > 0.05 ? pauseMs : spikeMs, budgetMs / 2) + TICK_MS;
      const limit = phase === "playing" ? Math.min(PLAY_PLAN_MS, budgetMs) : budgetMs - reserve;
      let slowest = 0;
      let units = 0;
      const readsBefore = layoutReads;
      const walkedBefore = normalizer.walked;
      for (let first = true; ; first = false) {
        const t = o.now();
        if (!first && t - start + typicalMs > limit) break;
        const changesBefore = bandChanges;
        const more = unit();
        units++;
        const d = o.now() - t;
        slowest = Math.max(slowest, d);
        typicalMs = Math.max(TICK_MS, typicalMs * 0.9 + d * 0.1);
        spikeMs = Math.max(spikeMs, d);
        pauseMs = Math.max(pauseMs, d);
        if (!more) break;
        if (enough && bandChanges !== changesBefore && enough()) break; // band() only moves when a block finishes
      }
      lastWork = { units, layoutReads: layoutReads - readsBefore, elementsWalked: normalizer.walked - walkedBefore };
      pausedShare = pausedShare * 0.95 + (slowest >= Math.max(0.8, 5 * typicalMs) ? 0.05 : 0);
      spikeMs *= 0.9; // a spike fades over a few dozen frames
      pauseMs = Math.max(2.5, pauseMs * 0.999); // over a few thousand
      maxStepMs = Math.max(maxStepMs, o.now() - start);
      return finished();
    },
    levelInput: () => {
      const visible = geometryOf(density) === "visible";
      const lines = (candidates ?? []).flatMap((b) => {
        const own = platforms.get(b.index) ?? [];
        return visible && own.length > 0 && transformedOf(elementOf(b)) ? own.map((p) => ({ ...p, transformed: true })) : own;
      });
      if (!visible) return { platforms: lines, solids: solids.map((s) => sourced(s)), ...pageSize() };
      const adopt = (made: { x: number; y: number; w: number; h: number }, from: SolidInput) => {
        const owner = owners.get(boxKey(from));
        if (owner && !owners.has(boxKey(made))) owners.set(boxKey(made), owner);
      };
      merged ??= rulesOf(mergeThinSolids(solids, RULE_MAX_PX, adopt), (rule, from) => adopt(ruleBox(rule), from)); // a rule's element: by its ruleBox
      const rules = merged.platforms.map((p) => {
        const source = sourceOf(owners.get(boxKey(ruleBox(p))));
        return source === undefined ? p : { ...p, source };
      });
      const turnedRules = rules.map((p) => (transformedOf(owners.get(boxKey(ruleBox(p)))) ? { ...p, transformed: true } : p));
      return uncovered({ platforms: [...lines, ...turnedRules], solids: merged.solids.map((s) => sourced(s)), ...pageSize() }, covers);
    },
    setDensity: (d) => {
      density = d;
      previous = new Map(); // platform shapes change with the preset: nothing to reuse
      startMeasuring();
    },
    rescan: () => {
      // Keep each measured block's box and platforms, to reuse where nothing moved.
      previous = new Map([...rects].flatMap(([b, rect]) => {
        const p = platforms.get(b.index);
        return p ? [[b.index, { rect, platforms: p }] as const] : [];
      }));
      startMeasuring();
    },
    setFocus: (y) => {
      focusY = y;
      sortQueue();
    },
    band: () => {
      if (queue === null) return null;
      const f = focusY ?? o.win.scrollY + o.win.innerHeight / 2;
      let top = Number.NEGATIVE_INFINITY;
      let bottom = Number.POSITIVE_INFINITY;
      const unmeasured = job ? [job.block, ...queue] : queue;
      for (const b of unmeasured) {
        const r = rects.get(b) as { top: number; bottom: number };
        if (r.bottom <= f) top = Math.max(top, r.bottom);
        else if (r.top >= f) bottom = Math.min(bottom, r.top);
        else return { top: f, bottom: f }; // the block at the focus itself isn't measured yet
      }
      return { top, bottom };
    },
    takeNew: () => {
      const out = fresh;
      fresh = [];
      return out;
    },
    get density() {
      return density;
    },
    get geometry() {
      return geometryOf(density);
    },
    solidOwner: (box) => owners.get(boxKey(box)) ?? null,
    blockRefOf,
    blockIdOf,
    elementOfBlock,
    blockIdOfElement,
    get lastWork() {
      return lastWork;
    },
    get progress() {
      const total = candidates?.length ?? 0;
      const left = queue === null ? total : queue.length + (job ? 1 : 0);
      return { scanned: total - left, total, maxStepMs };
    },
  };
};
