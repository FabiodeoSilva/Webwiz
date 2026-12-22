// Exact anchors for everything stored or sent (ADR-020, decision 1): a point on the
// page to a character of a block, and back. Unlike sim's linear GroundAnchor (local,
// per frame), this reads the browser's own character boxes, so it runs on demand
// only (a save, later a message), never in the frame.
//
// Points are document coordinates in CSS pixels (client position plus scroll).
import { blockRef, blockTable, normalize, resolveOffset, type Anchor, type BlockTable, type Confidence, type NormBlock, type TextSpan } from "@webwiz/protocol";
import { toNormTree } from "./dom-tree.js";
import { graphemeAt, snapToGrapheme } from "./grapheme.js";
import { langFromHost } from "./identity.js";

export type PagePoint = { x: number; y: number };
export type PageBox = { x: number; y: number; w: number; h: number };

/** One reading of the article: its blocks, mapped to the live DOM, and a resolver over them. */
export type Reading = { readonly blocks: readonly NormBlock<Node>[]; readonly table: BlockTable; readonly doc: Document };

/** The page's reading under `root`; with `skip`, without that subtree (the rest of the page around the article; ADR-024, decision 6). */
export const readPage = (root: Element, skip: Element | null = null): Reading => {
  const blocks = normalize(toNormTree(root, skip), { spans: true });
  return { blocks, table: blockTable(blocks), doc: root.ownerDocument };
};

type Rect = { left: number; top: number; right: number; bottom: number };
type CharAt = { span: TextSpan<Node>; k: number };

const scroll = (doc: Document) => ({ x: doc.defaultView?.scrollX ?? 0, y: doc.defaultView?.scrollY ?? 0 });
const contains = (r: Rect, x: number, y: number, slack = 0.5) =>
  x >= r.left - slack && x <= r.right + slack && y >= r.top - slack && y <= r.bottom + slack;
const area = (r: Rect) => (r.right - r.left) * (r.bottom - r.top);
const hasArea = (r: Rect) => r.right - r.left > 0 && r.bottom - r.top > 0;
/** How far a point is from a box: lines first (vertical distance), then along the line. */
const distance = (r: Rect, x: number, y: number) => {
  const dy = y < r.top ? r.top - y : y > r.bottom ? y - r.bottom : 0;
  const dx = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
  return dy * 1e4 + dx;
};

const rangeRects = (range: Range, node: Node, start: number, end: number): DOMRect[] => {
  range.setStart(node, start);
  range.setEnd(node, end);
  return [...range.getClientRects()];
};

/** The box of raw characters [k, end) of a span's text node: the first with any width. */
const charRect = (range: Range, node: Node, k: number, end = k + 1): DOMRect | undefined =>
  rangeRects(range, node, k, end).find((r) => r.width > 0) ?? rangeRects(range, node, k, end)[0];

const nodeLength = (span: TextSpan<Node>) => span.norm.length - 1;

/**
 * A span's boxes: a text node's line boxes, or a formula's one box (its math
 * element: one U+FFFC whose box is the whole formula, NORM_VERSION 5).
 */
const spanRects = (range: Range, span: TextSpan<Node>): DOMRect[] =>
  span.formula ? [(span.node as Element).getBoundingClientRect()] : rangeRects(range, span.node, 0, nodeLength(span));

/** The box of raw characters [k, end) of a span: for a formula, its whole box. */
const spanCharRect = (range: Range, span: TextSpan<Node>, k: number, end = k + 1): DOMRect | undefined =>
  span.formula ? (span.node as Element).getBoundingClientRect() : charRect(range, span.node, k, end);

const breaksOf = new WeakMap<NormBlock<Node>, readonly number[]>();
/**
 * Where each text node of a block starts, in block offsets, sorted: the browser's
 * caret never crosses a text node, so a grapheme never does either (grapheme.ts).
 */
export const textBreaks = (block: NormBlock<Node>): readonly number[] => {
  let out = breaksOf.get(block);
  if (!out) {
    const set = new Set<number>();
    for (const span of block.spans ?? []) if (nodeLength(span) > 0 && (span.norm[0] ?? 0) > 0) set.add(span.norm[0]!);
    out = [...set].sort((a, b) => a - b);
    breaksOf.set(block, out);
  }
  return out;
};

/** Whether an element is drawn: `visibility: hidden` and `collapse` are laid out but not shown. */
const shown = (doc: Document, el: Element): boolean => {
  const v = doc.defaultView?.getComputedStyle(el).visibility;
  return v !== "hidden" && v !== "collapse";
};

/**
 * The block character under a document point, snapped to a whole grapheme; a box
 * anchor for a block without text (a figure); null outside every block.
 */
export const anchorAt = (reading: Reading, point: PagePoint): Anchor | null => searchAt(reading, point, reading.blocks);

/**
 * The blocks' boxes, top and bottom in document px (scrolling the page doesn't move
 * them), measured once for the outline preview (anchorFrom) and kept until `forget`:
 * the caller forgets them whenever the layout may have changed (every rescan trigger,
 * a scroll inside the page) and on a new reading.
 */
export type BlockExtents = {
  readonly reading: Reading;
  forget(): void;
  near(y: number, margin: number): NormBlock<Node>[];
  /** Blocks the last `near` looked at: those in the bands it asked, never every block (P2 A3). */
  readonly examined: number;
};

/** The extents' index: bands of this many document px (a query reads one to three). */
const BAND_PX = 256;

export const blockExtents = (reading: Reading): BlockExtents => {
  let top: Float64Array | null = null;
  let bottom: Float64Array | null = null;
  /** Block indices by band, in reading order: built with the measure (P2 A3: no query scans every block). */
  let bands: Map<number, number[]> | null = null;
  let examined = 0;
  const index = () => {
    bands = new Map();
    for (let i = 0; i < top!.length; i++) {
      if (Number.isNaN(top![i]!)) continue;
      for (let b = Math.floor(top![i]! / BAND_PX); b <= Math.floor(bottom![i]! / BAND_PX); b++) {
        const list = bands.get(b);
        if (list) list.push(i);
        else bands.set(b, [i]);
      }
    }
  };
  const measure = () => {
    const sy = scroll(reading.doc).y;
    const n = reading.blocks.length;
    top = new Float64Array(n).fill(Number.NaN);
    bottom = new Float64Array(n).fill(Number.NaN);
    reading.blocks.forEach((block, i) => {
      const el = block.el as Element | undefined;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (!hasArea(r)) return;
      top![i] = r.top + sy;
      bottom![i] = r.bottom + sy;
    });
    index();
  };
  return {
    reading,
    get examined() {
      return examined;
    },
    forget() {
      top = bottom = bands = null;
    },
    /** The blocks, in reading order, whose box spans document height `y` give or take `margin` px. */
    near(y, margin) {
      if (!top || !bottom || !bands) measure();
      const found = new Set<number>();
      examined = 0;
      for (let b = Math.floor((y - margin) / BAND_PX); b <= Math.floor((y + margin) / BAND_PX); b++) {
        for (const i of bands!.get(b) ?? []) {
          examined++;
          if (y >= top![i]! - margin && y <= bottom![i]! + margin) found.add(i);
        }
      }
      return [...found].sort((a, b) => a - b).map((i) => reading.blocks[i]!);
    },
  };
};

/**
 * anchorAt for the outline preview (ruling 4 on #203), which runs every frame the
 * target or the pointer moves: the hit element's block first, then the full search.
 * - When a line of the innermost block holding `hit` is under the point, that block
 *   is the one anchorAt picks, and only it is measured.
 * - Otherwise anchorAt's search, over the blocks whose remembered box (`extents`)
 *   spans the point's height with 2 px to spare, each measured again: on an unchanged
 *   layout, the blocks anchorAt itself would look at (a page has thousands of blocks;
 *   one to three span a point).
 * Nothing it returns is saved or sent: saved anchors and grabs keep anchorAt. S11 and
 * the probe's lookup check hold the two equal.
 */
export const anchorFrom = (reading: Reading, point: PagePoint, hit: Element | null, extents: BlockExtents): Anchor | null => {
  const byEl = blocksByEl(reading);
  let block: NormBlock<Node> | undefined;
  for (let el: Element | null = hit; el && !block; el = el.parentElement) block = byEl.get(el);
  if (block?.text && block.spans?.length) {
    const { x: sx, y: sy } = scroll(reading.doc);
    const cx = point.x - sx;
    const cy = point.y - sy;
    const range = reading.doc.createRange();
    const el = block.el as Element;
    const rect = el.getBoundingClientRect();
    if (hasArea(rect) && cy >= rect.top - 0.5 && cy <= rect.bottom + 0.5 && block.spans.some((s) => spanRects(range, s).some((r) => contains(r, cx, cy))) && shown(reading.doc, el)) {
      const at = charNear(range, block, cx, cy);
      if (at) {
        const offset = Math.min(at.span.norm[at.k] ?? 0, block.text.length - 1);
        return { kind: "text", block: blockRef(block), offset: snapToGrapheme(block.text, offset, textBreaks(block)) };
      }
    }
  }
  // Extents of another reading are no use: this reading's, measured now (its epoch's index), not a scan of every block.
  return searchAt(reading, point, (extents.reading === reading ? extents : blockExtents(reading)).near(point.y, 2));
};

const blockLists = new WeakMap<Reading, { byEl: Map<Element, NormBlock<Node>[]>; spanNodes: Set<Node> }>();
/** The reading's blocks by element, every block of each in reading order, and its span nodes (built once per reading). */
const blockListsOf = (reading: Reading) => {
  let lists = blockLists.get(reading);
  if (!lists) {
    lists = { byEl: new Map(), spanNodes: new Set() };
    for (const b of reading.blocks) {
      if (b.el) {
        const list = lists.byEl.get(b.el as Element);
        if (list) list.push(b);
        else lists.byEl.set(b.el as Element, [b]);
      }
      for (const s of b.spans ?? []) lists.spanNodes.add(s.node);
    }
    blockLists.set(reading, lists);
  }
  return lists;
};
/** The blocks whose element is `el` or holds it, innermost first (P2 A3: an ancestor walk, not a scan of every block). */
export const blocksHolding = (reading: Reading, el: Element): NormBlock<Node>[] => {
  const { byEl } = blockListsOf(reading);
  const out: NormBlock<Node>[] = [];
  for (let up: Element | null = el; up; up = up.parentElement) out.push(...(byEl.get(up) ?? []));
  return out;
};
/** Whether any of the reading's span nodes is `el` or inside it. */
export const holdsReadingText = (reading: Reading, el: Element): boolean => {
  const { spanNodes } = blockListsOf(reading);
  if (spanNodes.has(el)) return true;
  const walker = el.ownerDocument.createTreeWalker(el, 0x5 /* SHOW_ELEMENT | SHOW_TEXT */);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (spanNodes.has(n)) return true;
  return false;
};

const blockOfEl = new WeakMap<Reading, Map<Element, NormBlock<Node>>>();
/** The reading's blocks by their element: the first block of each (built once per reading). */
const blocksByEl = (reading: Reading): Map<Element, NormBlock<Node>> => {
  let m = blockOfEl.get(reading);
  if (!m) {
    m = new Map();
    for (const b of reading.blocks) if (b.el && !m.has(b.el as Element)) m.set(b.el as Element, b);
    blockOfEl.set(reading, m);
  }
  return m;
};

/** anchorAt's search, over `blocks` (in reading order). */
const searchAt = (reading: Reading, point: PagePoint, blocks: readonly NormBlock<Node>[]): Anchor | null => {
  const { x: sx, y: sy } = scroll(reading.doc);
  const cx = point.x - sx;
  const cy = point.y - sy;
  const range = reading.doc.createRange();

  // Which block: the smallest with a line at the point, else the smallest whose box
  // holds it. Lines are looked for in every block whose box spans the point's height:
  // text can overflow its box sideways (a hanging indent in a citation list).
  let textHit: { block: NormBlock<Node>; area: number } | undefined;
  let boxHit: { block: NormBlock<Node>; area: number; rect: DOMRect } | undefined;
  for (const block of blocks) {
    const el = block.el as Element | undefined;
    if (!el) continue;
    const rect = el.getBoundingClientRect();
    if (!hasArea(rect) || cy < rect.top - 0.5 || cy > rect.bottom + 0.5) continue;
    const a = area(rect);
    const lines = (block.spans ?? []).some((s) => spanRects(range, s).some((r) => contains(r, cx, cy)));
    const inBox = contains(rect, cx, cy);
    // Laid out but not shown (a closed menu's items, over the content): never under the point.
    if ((lines || inBox) && !shown(reading.doc, el)) continue;
    if (lines && block.text && (!textHit || a < textHit.area)) textHit = { block, area: a };
    if (inBox && (!boxHit || a < boxHit.area)) boxHit = { block, area: a, rect };
  }
  const block = textHit?.block ?? (boxHit && boxHit.block.text && boxHit.block.spans?.length ? boxHit.block : undefined);
  if (block) {
    const at = charNear(range, block, cx, cy);
    if (at) {
      const offset = Math.min(at.span.norm[at.k] ?? 0, block.text.length - 1);
      return { kind: "text", block: blockRef(block), offset: snapToGrapheme(block.text, offset, textBreaks(block)) };
    }
  }
  if (!boxHit) return null;
  const r = boxHit.rect;
  const unit = (v: number) => Math.min(1, Math.max(0, v));
  return { kind: "box", block: blockRef(boxHit.block), u: unit((cx - r.left) / r.width), v: unit((cy - r.top) / r.height) };
};

/**
 * The raw character nearest a client point in a block: the line fragment nearest
 * the point, then a binary search to that line's characters (lines follow the text's
 * order, whatever its direction), then the character box holding or nearest the point.
 */
const charNear = (range: Range, block: NormBlock<Node>, cx: number, cy: number): CharAt | undefined => {
  let best: { span: TextSpan<Node>; rect: DOMRect; d: number } | undefined;
  for (const span of block.spans ?? []) {
    for (const rect of spanRects(range, span)) {
      if (!hasArea(rect)) continue;
      const d = distance(rect, cx, cy);
      if (!best || d < best.d) best = { span, rect, d };
    }
  }
  if (!best) return undefined;
  if (best.span.formula) return { span: best.span, k: 0 }; // a formula is one character
  const { span, rect: line } = best;
  const n = nodeLength(span);
  // Lines follow one another along the block axis: down in horizontal text, leftward
  // in vertical-rl, rightward in vertical-lr. `along` gives a box's position on that
  // axis, growing from line to line; `[lo, hi]` is the chosen line's extent on it.
  const host = (span.node.parentElement ?? block.el) as Element;
  const mode = host.ownerDocument.defaultView?.getComputedStyle(host).writingMode ?? "horizontal-tb";
  const along = (r: Rect) =>
    mode.startsWith("vertical") ? (mode === "vertical-lr" ? (r.left + r.right) / 2 : -(r.left + r.right) / 2) : (r.top + r.bottom) / 2;
  const [lo, hi] = mode.startsWith("vertical") ? (mode === "vertical-lr" ? [line.left, line.right] : [-line.right, -line.left]) : [line.top, line.bottom];
  // The position on that axis of the first character at or after k with a box
  // (collapsed whitespace has none), or +Infinity past the end.
  const centreFrom = (k: number): number => {
    for (let j = k; j < n; j++) {
      const r = charRect(range, span.node, j);
      if (r && hasArea(r)) return along(r);
    }
    return Number.POSITIVE_INFINITY;
  };
  const firstWhere = (test: (centre: number) => boolean) => {
    let a = 0;
    let b = n;
    while (a < b) {
      const mid = (a + b) >> 1;
      if (test(centreFrom(mid))) b = mid;
      else a = mid + 1;
    }
    return a;
  };
  const onLine = (r: Rect) => along(r) >= lo && along(r) <= hi;
  const nearest = (from: number, to: number) => {
    let found: { k: number; d: number } | undefined;
    for (let k = from; k < to; k++) {
      const r = charRect(range, span.node, k);
      if (!r || !hasArea(r) || !onLine(r)) continue;
      const d = distance(r, cx, cy);
      if (!found || d < found.d) found = { k, d };
      if (d === 0) break;
    }
    return found;
  };
  // The binary search assumes positions only grow along the node, which a text node
  // broken across columns (a multi-column list) breaks: then scan the whole node.
  const start = firstWhere((c) => c >= lo);
  const end = Math.max(start + 1, firstWhere((c) => c > hi));
  const found = nearest(start, Math.min(end, n)) ?? nearest(0, n);
  return found ? { span, k: found.k } : undefined;
};

const SPACE = /\s/;

/**
 * The raw character drawn for normalized offset `offset`, if one is: for a letter, the
 * one raw character that maps to it; for a space, the first raw whitespace of its run
 * (CSS draws the first and collapses the rest; trimmed whitespace maps to a letter, so
 * it never matches). None for a space that only element boundaries made.
 */
const rawAt = (block: NormBlock<Node>, offset: number): CharAt | undefined => {
  const space = SPACE.test(block.text[offset] ?? "");
  for (const span of block.spans ?? []) {
    if (span.formula) {
      if (span.norm[0] === offset) return { span, k: 0 };
      continue;
    }
    const raw = span.node.nodeValue ?? "";
    const n = nodeLength(span);
    for (let k = 0; k < n; k++) {
      if (span.norm[k] === offset && SPACE.test(raw[k]!) === space) return { span, k };
    }
  }
  return undefined;
};

/** Where an anchor is in this reading: its box, and how sure that is (ADR-001; week 5, ruling 1). */
export type Located = { box: PageBox | null; confidence: Exclude<Confidence, "lost">; relocated: boolean };

/**
 * Resolves an anchor in this reading: null when its block is lost. A text anchor
 * whose block's text changed follows the quote (`resolveOffset`), snapped to a whole
 * grapheme here, and is at most medium confidence; so is any anchor on an edition
 * without goldens. The box is null when the block isn't laid out.
 */
export const locateAnchor = (reading: Reading, anchor: Anchor): Located | null => {
  const located = locateUncapped(reading, anchor);
  return located && !hasGoldens(reading) && located.confidence === "high" ? { ...located, confidence: "medium" } : located;
};

/**
 * The editions whose normalization has golden files and passes S11. Normalization's
 * code doesn't depend on the language, but on any other edition a saved anchor
 * resolves at most medium until it does (ADR-024, decision 7).
 */
export const GOLDEN_EDITIONS: readonly string[] = ["en"];

const hasGoldens = (reading: Reading): boolean => {
  // The game runs on Wikipedia hosts only; a document elsewhere (a test's) isn't capped.
  const lang = langFromHost(reading.doc.defaultView?.location.host ?? "");
  return lang === null || GOLDEN_EDITIONS.includes(lang);
};

const locateUncapped = (reading: Reading, anchor: Anchor): Located | null => {
  const found = reading.table.resolve(anchor.block);
  if (found.index === null) return null;
  const block = reading.blocks[found.index];
  const el = block?.el as Element | undefined;
  if (!block || !el) return null;
  if (anchor.kind === "box") {
    const { x: sx, y: sy } = scroll(reading.doc);
    const r = el.getBoundingClientRect();
    const box = hasArea(r) ? { x: r.left + sx + anchor.u * r.width, y: r.top + sy + anchor.v * r.height, w: 0, h: 0 } : null;
    return { box, confidence: found.confidence, relocated: false };
  }
  const at = resolveOffset(anchor.block, anchor.offset, block.text, found.confidence);
  const offset = at.relocated ? snapToGrapheme(block.text, at.offset, textBreaks(block)) : anchor.offset;
  return { box: textBox(reading, block, el, offset), confidence: at.confidence as Located["confidence"], relocated: at.relocated };
};

/**
 * The innermost element holding an anchor's position: the element around the text
 * node a text anchor falls in (a formula's own element), or a box anchor's block.
 * Null when the block is lost in this reading.
 */
export const elementOf = (reading: Reading, anchor: Anchor): Element | null => {
  const found = reading.table.resolve(anchor.block);
  const block = found.index === null ? undefined : reading.blocks[found.index];
  const el = block?.el as Element | undefined;
  if (!block || !el) return null;
  if (anchor.kind === "box") return el;
  const at = rawAt(block, Math.min(anchor.offset, Math.max(0, block.text.length - 1)));
  if (!at) return el;
  return at.span.formula ? (at.span.node as Element) : (at.span.node.parentElement ?? el);
};

/**
 * Where characters [start, end) of a text anchor's block (normalized offsets) are in
 * the page: a text node and a [start, end) of its raw characters, one per node they
 * fall in, for a highlight's ranges (ADR-023). Collapsed whitespace inside the span
 * is included; formulas are left out. Empty when the block isn't in this reading.
 */
export type TextPiece = { node: Text; start: number; end: number };
export const textPieces = (reading: Reading, anchor: Anchor, start: number, end: number): TextPiece[] => {
  const found = reading.table.resolve(anchor.block);
  const block = found.index === null ? undefined : reading.blocks[found.index];
  if (!block || end <= start) return [];
  const out: TextPiece[] = [];
  for (const span of block.spans ?? []) {
    if (span.formula) continue;
    const n = nodeLength(span);
    let k0 = -1;
    let k1 = -1;
    for (let k = 0; k < n; k++) {
      const at = span.norm[k] ?? -1;
      if (at >= start && at < end) {
        if (k0 < 0) k0 = k;
        k1 = k + 1;
      }
    }
    if (k0 >= 0) out.push({ node: span.node as Text, start: k0, end: k1 });
  }
  return out;
};

/**
 * The box of the grapheme an anchor names, in document pixels; a box anchor's point
 * as a zero-size box. Null when the block is lost in this reading, or isn't laid out.
 */
export const boxOf = (reading: Reading, anchor: Anchor): PageBox | null => locateAnchor(reading, anchor)?.box ?? null;

/** The box of the grapheme at `offset` in a resolved block's normalized text. */
const textBox = (reading: Reading, block: NormBlock<Node>, el: Element, offset: number): PageBox | null => {
  const { x: sx, y: sy } = scroll(reading.doc);
  if (offset >= block.text.length && block.text.length > 0) {
    // After the last character (a caret there): a zero-width box at its trailing edge.
    const last = textBox(reading, block, el, snapToGrapheme(block.text, block.text.length - 1, textBreaks(block)));
    if (!last) return null;
    const rtl = el.ownerDocument.defaultView?.getComputedStyle(el).direction === "rtl";
    return { x: rtl ? last.x : last.x + last.w, y: last.y, w: 0, h: last.h };
  }
  const range = reading.doc.createRange();
  const at = rawAt(block, Math.max(0, offset));
  if (!at) {
    // A space that only element boundaries made (no character of its own): the end of
    // the character before it.
    const before = offset > 0 ? textBox(reading, block, el, offset - 1) : null;
    return before ? { x: before.x + before.w, y: before.y, w: 0, h: before.h } : null;
  }
  // The whole grapheme: up to where the next one starts, within this text node.
  const next = graphemeAt(block.text, Math.max(0, offset), textBreaks(block)).end;
  const n = nodeLength(at.span);
  let end = at.k + 1;
  // (Raw units that repeat an offset are collapsed whitespace: not part of it.)
  while (end < n && (at.span.norm[end] ?? 0) < next && (at.span.norm[end] ?? 0) > (at.span.norm[end - 1] ?? 0)) end++;
  const r = spanCharRect(range, at.span, at.k, end);
  if (!r) return null;
  return { x: r.left + sx, y: r.top + sy, w: r.width, h: r.height };
};

/** Where an anchor is on the page now: the middle of its grapheme's box. */
export const pointOf = (reading: Reading, anchor: Anchor): PagePoint | null => {
  const b = boxOf(reading, anchor);
  return b ? { x: b.x + b.w / 2, y: b.y + b.h / 2 } : null;
};

/**
 * The anchor of a raw DOM caret position (a text node and an offset in it), through
 * the spans: for checking our hit test against the browser's own. A caret at the
 * start of text normalization skips (a citation marker after a full stop) is the
 * same position as the end of the text node just before it, and one at its end the
 * start of the text node just after it.
 */
export const anchorOfCaret = (reading: Reading, node: Node, offset: number): Anchor | null => {
  const direct = mappedCaret(reading, node, offset);
  if (direct || node.nodeType !== 3) return direct;
  const walker = reading.doc.createTreeWalker(reading.doc.body, 4 /* NodeFilter.SHOW_TEXT */);
  walker.currentNode = node;
  if (offset === 0) {
    const before = walker.previousNode();
    if (before) return mappedCaret(reading, before, before.nodeValue?.length ?? 0);
  } else if (offset === (node.nodeValue?.length ?? 0)) {
    const after = walker.nextNode();
    if (after) return mappedCaret(reading, after, 0);
  }
  return null;
};

type SpanOf = { block: NormBlock<Node>; span: NonNullable<NormBlock<Node>["spans"]>[number]; seq: number };
const spanIndex = new WeakMap<Reading, { byNode: Map<Node, SpanOf>; formulas: Map<Node, SpanOf> }>();
/** The reading's spans by text node, and its formulas by element: the first in reading order of each (built once per reading). */
const spansOf = (reading: Reading) => {
  let index = spanIndex.get(reading);
  if (!index) {
    index = { byNode: new Map(), formulas: new Map() };
    let seq = 0;
    for (const block of reading.blocks) {
      for (const span of block.spans ?? []) {
        if (span.formula) { if (!index.formulas.has(span.node)) index.formulas.set(span.node, { block, span, seq }); }
        else if (!index.byNode.has(span.node)) index.byNode.set(span.node, { block, span, seq });
        seq++;
      }
    }
    spanIndex.set(reading, index);
  }
  return index;
};

const mappedCaret = (reading: Reading, node: Node, offset: number): Anchor | null => {
  const { byNode, formulas } = spansOf(reading);
  // Reading order decides between the formulas holding the node and the node's own span: the first wins.
  let formula: SpanOf | undefined;
  for (let up: Node | null = node; up; up = up.parentNode) {
    const f = formulas.get(up);
    if (f && (!formula || f.seq < formula.seq)) formula = f;
  }
  const own = byNode.get(node);
  const first = formula && own ? (formula.seq < own.seq ? formula : own) : (formula ?? own);
  if (!first) return null;
  // Inside a formula: offsets there aren't addressable, so its one character.
  if (first === formula) return { kind: "text", block: blockRef(first.block), offset: first.span.norm[0] ?? 0 };
  const norm = first.span.norm[Math.min(offset, nodeLength(first.span))] ?? 0;
  return { kind: "text", block: blockRef(first.block), offset: Math.min(norm, first.block.text.length) };
};
