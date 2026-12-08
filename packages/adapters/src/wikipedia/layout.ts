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

/** Part of a line: a box and the normalized characters in it; `math` marks a formula (one U+FFFC, its whole box). */
export type Fragment = { box: Box; start: number; end: number; math?: boolean };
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

/** Elements the scan makes solids (the outermost of nested ones). */
export const SOLID_SELECTOR = "figure, table, pre";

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
  const raw: TextLayout<Node> = given
    ? {
        fragments: (node) => given.fragments(node).map(toDoc),
        charBox: (node, offset) => {
          const b = given.charBox(node, offset);
          return b && toDoc(b);
        },
        contentBoxes: (el) => given.contentBoxes(el).map(toDoc),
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
      layoutReads++;
      const r = toDoc((solidElements[solidCursor++] as Element).getBoundingClientRect());
      if (r.right > r.left && r.bottom > r.top) solids.push({ x: r.left, y: r.top, w: r.right - r.left, h: r.bottom - r.top, blockId: -1 });
      return true;
    }
    if (placeCursor < textBlocks.length) {
      const b = textBlocks[placeCursor++] as NormBlock<Node>;
      if (inSolid(elementOf(b))) return true; // text inside figures, tables and code gets no platforms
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
      for (const f of job.fragmenter.fragments()) job.fragments.push(f);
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
    levelInput: () => ({
      platforms: (candidates ?? []).flatMap((b) => platforms.get(b.index) ?? []),
      solids,
      width: o.doc.documentElement.scrollWidth,
      height: o.doc.documentElement.scrollHeight,
      contentEmPx: contentEmPx(),
    }),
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
