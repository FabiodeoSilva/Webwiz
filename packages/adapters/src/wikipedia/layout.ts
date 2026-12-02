// The layout scan (extension doc, Section 5.5): the article → the sim's Level.
//
// - Text blocks become platforms per the density preset: A and C, one line
//   platform per line of text; B, one platform on each block's top edge. Every
//   platform keeps { blockId, charStart, charEnd }, from normalization's spans.
// - Figures, tables (the infobox included) and code blocks become solids; text
//   inside them gets no platforms.
// - The scan is incremental: blocks near the viewport first, within a time budget
//   per frame (≤ 2 ms, Section 9). Layout reads are grouped per block.

import { createNormalizer, type NormBlock, type TextSpan } from "@webwiz/protocol";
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
    fragments: () =>
      starts.length < boxes.length
        ? []
        : boxes.map((box, i) => ({
            box,
            start: span.norm[starts[i] as number] as number,
            end: span.norm[i + 1 < boxes.length ? (starts[i + 1] as number) : length] as number,
          })),
  };
};

/** All of a text node's line fragments at once. */
export const nodeFragments = <N>(layout: TextLayout<N>, span: TextSpan<N>): Fragment[] => {
  const f = createFragmenter(layout, span);
  while (!f.step());
  return f.fragments();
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
  /**
   * Scans until the budget runs out, in units of one line (or one block's text,
   * one solid, one block's position); a unit started in time may finish past it.
   * True once every block is scanned.
   */
  step(budgetMs: number): boolean;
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
  /** Blocks scanned of all (0 of 0 while the text is still being read), and the longest step so far. */
  readonly progress: { scanned: number; total: number; maxStepMs: number };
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
export const createScanner = (o: ScannerOptions): Scanner => {
  const toDoc = (b: Box): Box => ({
    left: b.left + o.win.scrollX,
    right: b.right + o.win.scrollX,
    top: b.top + o.win.scrollY,
    bottom: b.bottom + o.win.scrollY,
  });
  const given = o.layout;
  const layout: TextLayout<Node> = given
    ? {
        fragments: (node) => given.fragments(node).map(toDoc),
        charBox: (node, offset) => {
          const b = given.charBox(node, offset);
          return b && toDoc(b);
        },
        contentBoxes: (el) => given.contentBoxes(el).map(toDoc),
      }
    : domTextLayout(o.doc, o.win); // document coordinates straight from each read
  const normalizer = createNormalizer(toNormTree(o.root), { spans: true });
  const elementOf = (b: NormBlock<Node>) => b.el as Element;
  const inSolid = (el: Element) => {
    const solid = el.closest(SOLID_SELECTOR);
    return solid !== null && o.root.contains(solid);
  };

  let density = o.density;
  let textBlocks: NormBlock<Node>[] = []; // blocks with text, once it's read
  let candidates: NormBlock<Node>[] | null = null; // of those, the ones outside solids, once placed
  let kept: NormBlock<Node>[] = [];
  let solidElements: Element[] | null = null;
  let solids: SolidInput[] = [];
  let solidCursor = 0;
  let placeCursor = 0;
  const rects = new Map<NormBlock<Node>, { top: number; bottom: number }>();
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
  const platforms = new Map<number, PlatformInput[]>();
  let maxStepMs = 0;

  const startMeasuring = () => {
    solidElements = null;
    solids = [];
    solidCursor = 0;
    placeCursor = 0;
    kept = [];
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
    const found = blockPlatforms(groupLines(parts), { blockId: b.index, textLength: b.text.length, density: useDensity, scrollX: 0, scrollY: 0 });
    const clipped = found.flatMap((p) => clipToSolids(p, solids) ?? []);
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
    if (solidElements === null) {
      solidElements = Array.from(o.root.querySelectorAll(SOLID_SELECTOR)).filter((el) => !el.parentElement?.closest(SOLID_SELECTOR));
      return true;
    }
    if (solidCursor < solidElements.length) {
      const r = toDoc((solidElements[solidCursor++] as Element).getBoundingClientRect());
      if (r.right > r.left && r.bottom > r.top) solids.push({ x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top, blockId: -1 });
      return true;
    }
    if (placeCursor < textBlocks.length) {
      const b = textBlocks[placeCursor++] as NormBlock<Node>;
      if (inSolid(elementOf(b))) return true; // text inside figures, tables and code gets no platforms
      const r = elementOf(b).getBoundingClientRect();
      rects.set(b, { top: r.top + o.win.scrollY, bottom: r.bottom + o.win.scrollY });
      kept.push(b);
      return true;
    }
    if (queue === null) {
      candidates = kept;
      queue = [...kept];
      sortQueue();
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
      return true;
    }
    if (job.fragmenter === null) {
      job.fragmenter = createFragmenter(layout, spans[job.span] as TextSpan<Node>); // reads the node's line boxes
      return true;
    }
    if (job.fragmenter.step()) {
      job.fragments.push(...job.fragmenter.fragments());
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

  // Planning each frame (ruling 4 on the week 2 report). A frame ends when the
  // next unit wouldn't fit: elapsed + a typical unit + a reserve > budget. The
  // reserve is the largest recent spike (a minor garbage collection lands in about
  // one frame in two while the text is read, 1–2.5 ms; a layout recomputed on our
  // first read), at most half the budget, plus one clock tick: the page's clock
  // ticks in 0.1 ms steps. The first unit of a frame always runs, so a slow unit
  // can never stall the scan.
  const TICK_MS = 0.1;
  // A frame also plans to end early enough that one more pause (a minor
  // collection, up to 2.3 ms in a Chrome trace on Photosynthesis) still leaves it
  // within twice its budget, the cap of ruling 4: during play, 2 × 2 − 2.5 = 1.5 ms
  // of scanning. The allowance is the largest spike seen this session, fading
  // slowly, never below 2.5 ms: slower machines pause longer.
  const PAUSE_FLOOR_MS = 2.5;
  let pauseMs = PAUSE_FLOOR_MS;
  let typicalMs = TICK_MS;
  // How often a frame holds a pause (a unit over 0.8 ms and 5× the typical one),
  // as a moving share. While the text is read, about every other frame does: a
  // 95th percentile can't absorb that, so frames keep a whole pause in reserve.
  // During play it's far under 5%: the percentile absorbs those, and the 2× limit
  // below covers them.
  let pausedShare = 0.5;
  let spikeMs = 2.5; // until measured: about the largest minor collection seen while reading the text

  return {
    step: (budgetMs) => {
      const start = o.now();
      const reserve = Math.min(pausedShare > 0.05 ? pauseMs : spikeMs, budgetMs / 2) + TICK_MS;
      let slowest = 0;
      const limit = Math.min(budgetMs - reserve, 2 * budgetMs - pauseMs);
      for (let first = true; ; first = false) {
        const t = o.now();
        if (!first && t - start + typicalMs > limit) break;
        const more = unit();
        const d = o.now() - t;
        slowest = Math.max(slowest, d);
        typicalMs = Math.max(TICK_MS, typicalMs * 0.9 + d * 0.1);
        spikeMs = Math.max(spikeMs, d);
        pauseMs = Math.max(pauseMs, d);
        if (!more) break;
      }
      pausedShare = pausedShare * 0.95 + (slowest >= Math.max(0.8, 5 * typicalMs) ? 0.05 : 0);
      spikeMs *= 0.9; // a spike fades over a few dozen frames
      pauseMs = Math.max(PAUSE_FLOOR_MS, pauseMs * 0.999); // over a few thousand
      maxStepMs = Math.max(maxStepMs, o.now() - start);
      return finished();
    },
    levelInput: () => ({
      platforms: (candidates ?? []).flatMap((b) => platforms.get(b.index) ?? []),
      solids,
      width: o.doc.documentElement.scrollWidth,
      height: o.doc.documentElement.scrollHeight,
      contentEmPx: contentEmPx(),
    }),
    setDensity: (d) => {
      density = d;
      startMeasuring();
    },
    rescan: startMeasuring,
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
    get progress() {
      const total = candidates?.length ?? 0;
      const left = queue === null ? total : queue.length + (job ? 1 : 0);
      return { scanned: total - left, total, maxStepMs };
    },
  };
};
