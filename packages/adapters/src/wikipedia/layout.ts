// The layout scan (extension doc, Section 5.5): the article → the sim's Level.
//
// - Text blocks become platforms per the density preset: A and C, one line
//   platform per line of text; B, one platform on each block's top edge. Every
//   platform keeps { blockId, charStart, charEnd }, from normalization's spans.
// - Figures, tables (the infobox included) and code blocks become solids; text
//   inside them gets no platforms.
// - The scan is incremental: blocks near the viewport first, within a time budget
//   per frame (≤ 2 ms, Section 9). Layout reads are grouped per block.

import { normalize, type NormBlock, type TextSpan } from "@webwiz/protocol";
import type { LevelInput, PlatformDensity, PlatformInput, SolidInput } from "@webwiz/sim";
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
};

/** Part of a line: a box and the normalized characters in it. */
export type Fragment = { box: Box; start: number; end: number };
export type Line = { x0: number; x1: number; top: number; bottom: number; start: number; end: number };

const hasArea = (b: Box) => b.right > b.left && b.bottom > b.top;

/**
 * Splits one text node into per-line fragments. getClientRects() gives a box per
 * line; the offset where each line starts is found by binary search over
 * character boxes. Collapsed whitespace has an empty box: like the browser, it
 * hangs on the line of the visible character before it.
 */
export const nodeFragments = <N>(layout: TextLayout<N>, span: TextSpan<N>): Fragment[] => {
  const boxes = layout.fragments(span.node).filter(hasArea);
  const length = span.norm.length - 1;
  if (boxes.length === 0 || length <= 0) return [];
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
  const starts = [0];
  for (let i = 1; i < boxes.length; i++) {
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
  }
  return boxes.map((box, i) => ({
    box,
    start: span.norm[starts[i] as number] as number,
    end: span.norm[i + 1 < boxes.length ? (starts[i + 1] as number) : length] as number,
  }));
};

/**
 * Groups fragments into lines, in reading order. Walking the characters in order,
 * a fragment starts a new line when it wraps: it begins left of the line's right
 * end and sits below the line (its vertical middle past the line's bottom).
 * Subscripts and stacked super/subscripts (HCO₃⁻) stick out above or below their
 * line but don't wrap, so they stay on it. A line's top is the top of its widest
 * fragment: the text, not a script poking above it.
 */
export const groupLines = (fragments: readonly Fragment[]): Line[] => {
  const lines: (Line & { widest: number })[] = [];
  for (const f of [...fragments].sort((a, b) => a.start - b.start || a.box.top - b.box.top)) {
    const line = lines.at(-1);
    const width = f.box.right - f.box.left;
    const wraps = !line || ((f.box.top + f.box.bottom) / 2 > line.bottom && f.box.left < line.x1 - 1);
    if (wraps) {
      lines.push({ x0: f.box.left, x1: f.box.right, top: f.box.top, bottom: f.box.bottom, start: f.start, end: f.end, widest: width });
      continue;
    }
    line.x0 = Math.min(line.x0, f.box.left);
    line.x1 = Math.max(line.x1, f.box.right);
    line.bottom = Math.max(line.bottom, f.box.bottom);
    line.end = Math.max(line.end, f.end);
    if (width > line.widest) {
      line.widest = width;
      line.top = f.box.top;
    }
  }
  return lines.map(({ widest: _, ...line }) => line);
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

/** The real layout reads, through one reused Range. */
export const domTextLayout = (doc: Document): TextLayout<Node> => {
  const range = doc.createRange();
  const toBox = (r: DOMRect): Box => ({ left: r.left, top: r.top, right: r.right, bottom: r.bottom });
  return {
    fragments: (node) => {
      range.selectNodeContents(node);
      return Array.from(range.getClientRects(), toBox);
    },
    contentBoxes: (el) => {
      range.selectNodeContents(el);
      return Array.from(range.getClientRects(), toBox);
    },
    charBox: (node, offset) => {
      range.setStart(node, offset);
      range.setEnd(node, offset + 1);
      return toBox(range.getBoundingClientRect());
    },
  };
};

const SOLID_SELECTOR = "figure, table, pre";

export type ScannerOptions = {
  doc: Document;
  win: Window;
  root: Element;
  density: PlatformDensity;
  /** A clock for the per-frame budget (performance.now in the page). */
  now: () => number;
  layout?: TextLayout<Node>;
};

export type Scanner = {
  /** Scans until the budget runs out; true once every block is scanned. */
  step(budgetMs: number): boolean;
  /** The level as scanned so far. */
  levelInput(): LevelInput;
  /** Switches preset and rescans every block (the S1 tuning panel). */
  setDensity(density: PlatformDensity): void;
  /** Rescans everything, nearest the viewport first (layout changed). */
  rescan(): void;
  readonly density: PlatformDensity;
  /** Blocks scanned of all, and the longest single step so far (the per-frame budget check). */
  readonly progress: { scanned: number; total: number; maxStepMs: number };
};

export const createScanner = (o: ScannerOptions): Scanner => {
  const layout = o.layout ?? domTextLayout(o.doc);
  const blocks = normalize(toNormTree(o.root), { spans: true }) as NormBlock<Node>[];
  const elementOf = (b: NormBlock<Node>) => b.el as Element;
  const inSolid = (el: Element) => el.closest(SOLID_SELECTOR) !== null && o.root.contains(el.closest(SOLID_SELECTOR));
  // Text blocks that can carry platforms; figures and text inside solids can't.
  const candidates = blocks.filter((b) => b.kind !== "figure" && b.text !== "" && !inSolid(elementOf(b)));
  const solidElements = Array.from(o.root.querySelectorAll(SOLID_SELECTOR)).filter((el) => !el.parentElement?.closest(SOLID_SELECTOR));

  let density = o.density;
  let solids: SolidInput[] | null = null;
  const platforms = new Map<number, PlatformInput[]>();
  let queue: NormBlock<Node>[] = [];
  let maxStepMs = 0;

  const enqueueAll = () => {
    const mid = o.win.scrollY + o.win.innerHeight / 2;
    const tops = new Map(candidates.map((b) => [b, elementOf(b).getBoundingClientRect().top + o.win.scrollY]));
    queue = [...candidates].sort((a, b) => Math.abs((tops.get(a) as number) - mid) - Math.abs((tops.get(b) as number) - mid));
  };

  const scanSolids = (): SolidInput[] =>
    solidElements.flatMap((el) => {
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) return [];
      return [{ x: r.left + o.win.scrollX, y: r.top + o.win.scrollY, w: r.width, h: r.height, blockId: -1 }];
    });

  const scanBlock = (b: NormBlock<Node>) => {
    const scrollX = o.win.scrollX;
    const scrollY = o.win.scrollY;
    let lines: Line[];
    let useDensity = density;
    if (b.spans) {
      lines = groupLines(b.spans.flatMap((s) => nodeFragments(layout, s)));
    } else {
      // No exact character map (NFC would change the text): a top-edge platform only.
      lines = groupLines(layout.contentBoxes(elementOf(b)).filter(hasArea).map((box) => ({ box, start: 0, end: b.text.length })));
      useDensity = "B";
    }
    const found = blockPlatforms(lines, { blockId: b.index, textLength: b.text.length, density: useDensity, scrollX, scrollY });
    platforms.set(b.index, found.flatMap((p) => clipToSolids(p, solids ?? []) ?? []));
  };

  const contentEmPx = () => {
    const p = o.root.querySelector("p");
    const size = p ? Number.parseFloat(o.win.getComputedStyle(p).fontSize) : Number.NaN;
    return Number.isFinite(size) && size > 0 ? size : 14;
  };

  enqueueAll();

  return {
    step: (budgetMs) => {
      const start = o.now();
      solids ??= scanSolids();
      while (queue.length > 0 && o.now() - start < budgetMs) scanBlock(queue.shift() as NormBlock<Node>);
      maxStepMs = Math.max(maxStepMs, o.now() - start);
      return queue.length === 0;
    },
    levelInput: () => ({
      platforms: candidates.flatMap((b) => platforms.get(b.index) ?? []),
      solids: solids ?? [],
      width: o.doc.documentElement.scrollWidth,
      height: o.doc.documentElement.scrollHeight,
      contentEmPx: contentEmPx(),
    }),
    setDensity: (d) => {
      density = d;
      platforms.clear();
      enqueueAll();
    },
    rescan: () => {
      solids = null;
      platforms.clear();
      enqueueAll();
    },
    get density() {
      return density;
    },
    get progress() {
      return { scanned: candidates.length - queue.length, total: candidates.length, maxStepMs };
    },
  };
};
