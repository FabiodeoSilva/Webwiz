// Live pieces (docs/plans/physics.md, P1, under the laws L1–L8): the words in a zone
// around the wizard, attached to the page as compound bodies, one per run of
// neighbouring words on a line (the physics wrapper does the striking and breaking).
// This file keeps the zone: which words are live, read from the layout in the task
// after the frame (ADR-019), never inside the frame. Everything a word needs to leave
// the page is measured then (its ranges, its rects, its look), so when it breaks off
// inside the frame its hole opens in the same step with no layout read (L2).
//
// Breakage (cracked attachments, cut boundaries) lasts while the layout does: a new
// epoch (a real layout change, L7) drops it and the zone is read again, its words whole.
import { REST_BLOCK_BASE, elementOf, langOf, textPieces, type GrabTarget, type Ink, type InkTrim, type Reading } from "@webwiz/adapters";
import { DEFAULT_PROP_PHYSICS, type PiecePhysics, type PropPhysics } from "@webwiz/content";
import type { Anchor, BlockRef, PropSnapshot } from "@webwiz/protocol";
import { validHoleRect, type PageBox } from "@webwiz/render";
import type { HoleRect, Level, PieceEvent, Physics, Platform, Solid, Wizard } from "@webwiz/sim";
import { claimLoose, pieceObj, type Interval, type Ledger, type LiveAtom } from "./ledger";
import { admissibleOf, isImageSource, isPaintSource, isRuleSource, recordSource, sourceIntact, type SourceRecord, type PaintSourceRecord } from "./source";
import { matterOf } from "./matter";
import { ZONE_KINDS, type ZoneRead } from "./pieces/kinds";
import { LETTERS, letterAtoms, type LetterBudget } from "./pieces/letters";
import { DEFAULT_STRIKE_ZONES, LETTER_LIMITS, type StrikeZoneTuning } from "@webwiz/content";
import { strikeZones, strikeZonesDue, type Mover, type StrikeZone } from "./pieces/strike-zones";
import { createMatterIndex } from "./pieces/matter-index";
import { keptKey, type Shift } from "./pieces/reconcile";

export type PiecesOptions = {
  tuning: PiecePhysics;
  /** P3 A1: the zones a moving body brings (default DEFAULT_STRIKE_ZONES). */
  strikes?: StrikeZoneTuning;
  drawLimit?: () => number;
  /** P2 candidate: split verified plain words into immutable grapheme atoms. */
  letters?: boolean;
  rules?: boolean;
  images?: boolean;
  paint?: boolean;
  paintAvailable?(source: PaintSourceRecord): boolean;
  paintFrames?(): boolean;
  structureFrames?: boolean;
  containmentFrames?: boolean;
  detachedFrameSides?(el: Element): readonly PaintSourceRecord[];
  frameMasked?(el: Element): boolean;
  propPhysics?: PropPhysics;
  imageOwner?(s: Solid): Element | null;
  imageAvailable?(el: Element): boolean;
  ruleMasked?(el: Element): boolean;
  ruleOwner?(p: Platform): Element | null;
  read(): Reading;
  /** The article's block for a platform's blockId (the scanner's), or null. */
  blockRefOf(blockId: number): BlockRef | null;
  /** Whether a box is already in a hole. */
  taken(box: PageBox): boolean;
  /** The source ledger (L1), shared with the grabs. */
  ledger: Ledger;
  /** A word's look, as a grab would snapshot it (reads computed style: in the task after the frame). */
  snapshot(target: GrabTarget, reading: Reading): PropSnapshot | null;
  /** Big text's ink (Section 5.5, amended): words and letters at least its minPx tall are trimmed to it. */
  ink?: Ink;
};

/** A word's body: its box, trimmed to its ink when it was (Section 5.5, amended). */
export const bodyBox = (w: Pick<LiveWord, "box" | "ink">): PageBox =>
  w.ink ? { x: w.box.x, y: w.box.y + w.ink.top, w: w.box.w, h: Math.max(1, w.box.h - w.ink.top - w.ink.bottom) } : w.box;
/** Where its drawing sits from its body's centre, px down: what the trim took off the top less the bottom, halved. */
export const inkOffset = (w: Pick<LiveWord, "ink">): number => (w.ink ? (w.ink.bottom - w.ink.top) / 2 : 0);

/** A live word: everything it needs to leave the page without reading layout. */
export type LiveWord = LiveAtom & {
  anchor: Anchor;
  /** Its ink box on its line, document px. */
  box: PageBox;
  /**
   * How far its body comes in from `box` at the top and the bottom, px (Section 5.5, amended:
   * big text is matter only where its letters are). Absent: the body is `box`.
   */
  ink?: InkTrim;
  /** Its characters on the page, and their rects (document px): its hole. */
  ranges: Range[];
  rects: HoleRect[];
  snapshot: PropSnapshot;
  /** The platform (line) it sits on. */
  line: number;
  sourceSolid?: number;
  /** Stable scanner block owner for text masks, inherited by graphemes. */
  textSource?: number;
  /** P2: one original word per cohort; a missing interval always cuts the run. */
  group?: string;
  /** What it was read from (finding 6): its nodes, its text, the geometry generation. */
  source: SourceRecord;
};

export { letterAtoms } from "./pieces/letters";

/** Words that came off the page in one body (a "loose" event), claimed for it. */
export type Loosened = { body: number; words: LiveWord[]; batch?: number };

export type PiecesStatus = {
  /** Attached words now, and loose bodies in the simulation. */
  live: number;
  loose: number;
  /** Words off the page so far, attachments cracked, boundaries cut, loose bodies split. */
  freed: number;
  cracked: number;
  cut: number;
  split: number;
  /** Pieces healed so far. */
  healed: number;
  /** Loose bodies welded back because they couldn't be published (finding 1: never, but for failure injection). */
  aborted: number;
  /** Layout epochs since the game began (L7). */
  epoch: number;
  /** Zone reads so far, and the last one's duration, ms. */
  reads: number;
  lastReadMs: number;
  /** Strike zones read so far (P3 A1): zone reads with at least one, and the words they read. */
  strikeReads: number;
  strikeWords: number;
  /** Lines zone reads took from the page's matter record, and lines they walked on the page (P3 A1). */
  recordLines: number;
  pageLines: number;
};


/** The page's matter record (P3 A1): words and lines in it, bytes, whether it is whole, and the cost of building it, ms. */
export type MatterIndexStatus = { words: number; lines: number; bytes: number; complete: boolean; slices: number; buildMs: number; sliceMaxMs: number };

export const createPieces = (o: PiecesOptions) => {
  /** Live (attached) words by key (block fingerprint, copy and start offset). */
  const live = new Map<string, LiveWord>();
  const materialPhysics = o.propPhysics ?? DEFAULT_PROP_PHYSICS;
  const strikeT = o.strikes ?? DEFAULT_STRIKE_ZONES;
  /** Words whose attachment cracked, and neighbour pairs cut: kept until the layout changes. */
  const cracked = new Set<string>();
  const cutPairs = new Set<string>();
  /** The words each loose body carries (for splits and heals). */
  const loose = new Map<number, LiveWord[]>();
  let readAt: { x: number; y: number } | null = null;
  let dirty = true;
  /** The geometry generation (finding 6): moves on with every mutation, resize or style change the game sees. */
  let generation = 0;
  /** Each word's letters as measured, by word and scroll, for this layout generation (B1). */
  const letterCache = new Map<string, LiveWord[] | null>();
  let letterGeneration = -1;
  /**
   * Each word's trim as first read this epoch (followup triage, ruling 4): its mass is fixed when it is
   * admitted, so a font that loads later reweighs nothing until the page really reflows.
   */
  const inkOfWord = new Map<string, InkTrim | null>();
  const wordInk = (key: string, read: () => InkTrim | null): InkTrim | null => {
    const known = inkOfWord.get(key);
    if (known !== undefined) return known;
    const t = read();
    inkOfWord.set(key, t);
    return t;
  };
  let lettersPending = false;
  const counts = { freed: 0, cracked: 0, cut: 0, split: 0, healed: 0, aborted: 0, epoch: 0, reads: 0, lastReadMs: 0, strikeReads: 0, strikeWords: 0, recordLines: 0, pageLines: 0 };
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  const centreOf = (w: Wizard) => ({ x: w.x + w.w / 2, y: w.y + w.h / 2 });
  /** The live zone around the wizard, document px. */
  const zoneOf = (w: Wizard): PageBox => {
    const c = centreOf(w);
    return { x: c.x - o.tuning.zoneHalfW, y: c.y - o.tuning.zoneHalfH, w: 2 * o.tuning.zoneHalfW, h: 2 * o.tuning.zoneHalfH };
  };

  /** Word segmenters by language, and each block's words (normalized offsets), segmented once per reading. */
  const segmenters = new Map<string, Intl.Segmenter>();
  const wordsOfBlock = new Map<number, { start: number; end: number }[]>();
  let wordsReading: Reading | null = null;
  const segmenter = (lang: string) => {
    let seg = segmenters.get(lang);
    if (!seg) {
      try {
        seg = new Intl.Segmenter(lang || undefined, { granularity: "word" });
      } catch {
        seg = new Intl.Segmenter(undefined, { granularity: "word" });
      }
      segmenters.set(lang, seg);
    }
    return seg;
  };
  const blockWords = (reading: Reading, index: number, text: string, lang: string) => {
    if (wordsReading !== reading) {
      wordsReading = reading;
      wordsOfBlock.clear();
    }
    let words = wordsOfBlock.get(index);
    if (!words) {
      words = [];
      for (const s of segmenter(lang).segment(text)) if (s.isWordLike) words.push({ start: s.index, end: s.index + s.segment.length });
      wordsOfBlock.set(index, words);
    }
    return words;
  };
  /** Not a plain word (a link, a heading, a footnote mark, a formula): not live in P1. */
  const NOT_PLAIN = "a, h1, h2, h3, h4, h5, h6, sup, sub, math, .mwe-math-element, .reference, figure, table";

  /** The bodies the solver moves now (P3 A1): loose and thrown matter, never what he holds or what is dormant. */
  const moversOf = (physics: Physics): Mover[] =>
    physics.props().filter((q) => q.mode !== "carried" && !q.dormant && !q.sleeping).map((q) => ({ id: q.id, x: q.x, y: q.y, w: q.w, h: q.h, vx: q.vx, vy: q.vy }));
  /** The strike zones read last (P3 A1). */
  let readStrikes: StrikeZone[] = [];

  /**
   * Every plain word on the article's text lines in the zones, measured for leaving: one range
   * per text piece, its rects, its look. A word a claim covers (L1) or that is in a hole isn't
   * live, nor is one broken over two lines. His zone comes first, nearest him first, up to
   * `maxPieces`; then each strike zone (P3 A1), nearest its middle first, up to `strikePieces`.
   * A word in two zones is the first one's.
   */
  const wordsIn = (level: Level, w: Wizard, strikes: readonly StrikeZone[] = []): LiveWord[][] => {
    const c = centreOf(w);
    const zones = [{ box: zoneOf(w), at: c, cap: o.tuning.maxPieces }, ...strikes.map((s) => ({ box: s.read, at: { x: s.read.x + s.read.w / 2, y: s.read.y + s.read.h / 2 }, cap: strikeT.strikePieces }))];
    const taken = new Set<string>();
    return zones.map((zone) => {
      const found = wordsInZone(level, zone.box).filter((x) => !taken.has(x.key));
      const d = (t: LiveWord) => Math.hypot(t.box.x + t.box.w / 2 - zone.at.x, t.box.y + t.box.h / 2 - zone.at.y);
      const mine = found.sort((a, b) => d(a) - d(b) || (a.key < b.key ? -1 : 1)).slice(0, zone.cap);
      for (const x of mine) taken.add(x.key);
      return mine;
    });
  };

  /** Every plain word inside one zone, unordered. */
  /** A text line the zone reads from: an article line with text, its block resolved. */
  const lineOf = (reading: Reading, p: Platform) => {
    if (p.kind !== "line" || p.blockId < 0 || p.blockId >= REST_BLOCK_BASE || p.charEnd <= p.charStart) return null;
    const ref = o.blockRefOf(p.blockId);
    if (!ref) return null;
    const found = reading.table.resolve(ref);
    const block = found.index === null ? undefined : reading.blocks[found.index];
    if (!block || found.index === null) return null;
    return { ref, index: found.index, block };
  };
  /** The line's words by text offsets (what segmentation gives), not yet measured. */
  const wordsOnLine = (reading: Reading, p: Platform, line: NonNullable<ReturnType<typeof lineOf>>) => {
    const el = elementOf(reading, { kind: "text", block: line.ref, offset: p.charStart });
    return blockWords(reading, line.index, line.block.text, el ? langOf(el) : "")
      .filter((word) => !(word.end <= p.charStart || word.start < p.charStart || word.start >= p.charEnd));
  };
  /**
   * A plain word measured: its text pieces, ranges, rects and box, document px. Null for a word
   * in a link, heading, footnote mark or formula, one with no box, or one broken over two lines
   * (one body in two places).
   */
  const measureWord = (reading: Reading, ref: BlockRef, word: { start: number; end: number }, sx: number, sy: number) => {
    const anchor: Anchor = { kind: "text", block: ref, offset: word.start };
    const parts = textPieces(reading, anchor, word.start, word.end);
    if (parts.length === 0 || parts.some((t) => t.node.parentElement?.closest(NOT_PLAIN))) return null;
    const ranges: Range[] = [];
    const rects: HoleRect[] = [];
    let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
    for (const t of parts) {
      const range = reading.doc.createRange();
      range.setStart(t.node, t.start);
      range.setEnd(t.node, t.end);
      ranges.push(range);
      for (const r of range.getClientRects()) {
        if (r.width <= 0 || r.height <= 0) continue;
        rects.push({ x: r.left + sx, y: r.top + sy, w: r.width, h: r.height });
        box = box ? { x0: Math.min(box.x0, r.left), y0: Math.min(box.y0, r.top), x1: Math.max(box.x1, r.right), y1: Math.max(box.y1, r.bottom) } : { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
      }
    }
    if (!box) return null;
    const b: PageBox = { x: box.x0 + sx, y: box.y0 + sy, w: box.x1 - box.x0, h: box.y1 - box.y0 };
    if (rects.some((r) => r.y + r.h / 2 < b.y + b.h / 4 || r.y + r.h / 2 > b.y + (3 * b.h) / 4)) return null;
    return { anchor, parts, ranges, rects, box: b };
  };

  /**
   * P3 A1 step 2: every plain word on the article's text lines, recorded once per layout
   * (generation) and level, a slice of lines at a time after the frame. A zone read takes a
   * recorded line's words from it, so only the words in the zone are measured again.
   */
  const index = createMatterIndex();
  const build = { level: null as Level | null, generation: -1, lines: [] as Platform[], next: 0, slices: 0, buildMs: 0, sliceMaxMs: 0 };
  const indexCurrent = (level: Level) => build.level === level && build.generation === generation;
  const indexSlice = (level: Level, budgetMs: number) => {
    const t0 = performance.now();
    if (!indexCurrent(level)) {
      index.clear();
      Object.assign(build, { level, generation, lines: level.platforms.filter((p) => p.kind === "line").sort((a, b) => a.id - b.id), next: 0, slices: 0, buildMs: 0, sliceMaxMs: 0 });
    }
    const reading = o.read();
    const sx = reading.doc.defaultView?.scrollX ?? 0;
    const sy = reading.doc.defaultView?.scrollY ?? 0;
    while (build.next < build.lines.length && performance.now() - t0 < budgetMs) {
      const p = build.lines[build.next++]!;
      const line = lineOf(reading, p);
      if (!line) continue;
      const words = [];
      for (const word of wordsOnLine(reading, p, line)) {
        const m = measureWord(reading, line.ref, word, sx, sy);
        if (m) words.push({ ...m.box, block: line.index, start: word.start, end: word.end });
      }
      index.addLine(p.id, words);
    }
    if (build.next >= build.lines.length && !index.sealed()) index.seal();
    const ms = performance.now() - t0;
    build.slices++;
    build.buildMs += ms;
    build.sliceMaxMs = Math.max(build.sliceMaxMs, ms);
  };

  const wordsInZone = (level: Level, z: PageBox): LiveWord[] => {
    const reading = o.read();
    const doc = reading.doc;
    const sx = doc.defaultView?.scrollX ?? 0;
    const sy = doc.defaultView?.scrollY ?? 0;
    const out = new Map<string, LiveWord>();
    // A px of slack: the record keeps boxes as f32, and the fresh measurement below decides.
    const near = { x: z.x - 1, y: z.y - 1, w: z.w + 2, h: z.h + 2 };
    const recorded = indexCurrent(level);
    for (const p of level.platformsIn(z.x, z.y, z.x + z.w, z.y + z.h)) {
      const line = lineOf(reading, p);
      if (!line) continue;
      const { ref, block } = line;
      const fromRecord = recorded && index.hasLine(p.id);
      if (fromRecord) counts.recordLines++;
      else counts.pageLines++;
      const words = fromRecord ? index.wordsOn(p.id, near) : wordsOnLine(reading, p, line);
      for (const word of words) {
        const key = `${ref.fp}:${ref.occ}:${word.start}`;
        const interval: Interval = { block: `${ref.fp}:${ref.occ}`, start: word.start, end: word.end };
        if (out.has(key) || (!o.letters && o.ledger.ownerOf(interval) !== null)) continue;
        const m = measureWord(reading, ref, word, sx, sy);
        if (!m) continue;
        const { anchor, parts, ranges, rects, box: b } = m;
        if (b.x < z.x || b.x + b.w > z.x + z.w || b.y < z.y || b.y + b.h > z.y + z.h || (!o.letters && o.taken(b))) continue;
        const holder = parts[0]!.node.parentElement;
        if (!holder) continue;
        const text = block.text.slice(word.start, word.end);
        const ink = o.ink ? wordInk(key, () => o.ink!.trim(holder, text, b.h)) : null;
        const target: GrabTarget = { kind: "word", el: holder, box: b, anchor, text, word: { start: word.start, end: word.end } };
        const snapshot = o.snapshot(target, reading);
        if (!snapshot) continue;
        const source = recordSource(ranges, generation);
        const unchanged = () => sourceIntact(source, generation); // DOM only, no layout read
        out.set(key, { key, interval, unchanged, anchor, box: b, ...(ink ? { ink } : {}), ranges, rects, snapshot, line: p.id, source, ...(p.source !== undefined ? { textSource: p.source } : {}) });
      }
    }
    return [...out.values()];
  };

  /** Every attached compound out of the simulation (those a fracture split off too). */
  const dropCompounds = (physics: Physics | null) => {
    if (__PHYSICS_PREVIEW__ && o.structureFrames) physics?.setSupportNetworks([]);
    if (__PHYSICS_PREVIEW__ && o.containmentFrames) physics?.setContainments([]);
    for (const id of physics?.compounds().attached ?? []) physics!.removeCompound(id);
  };

  return {
    zoneOf,
    /** Whether the page's matter record still lacks lines for this level and layout (P3 A1). */
    indexDue: (level: Level | null): boolean => level !== null && !(indexCurrent(level) && index.sealed()),
    /** Records the next lines of the page's matter, within `budgetMs` (a read after the frame; no writes). */
    indexSlice,
    /** The record's size and cost so far (P3 A1). */
    indexStatus: (): MatterIndexStatus => ({ words: index.words(), lines: index.lines(), bytes: index.bytes(), complete: index.sealed(), slices: build.slices, buildMs: build.buildMs, sliceMaxMs: build.sliceMaxMs }),
    /** Whether the zone needs reading again (cheap: inside the frame). */
    due(w: Wizard | null, level: Level | null, physics: Physics | null = null): boolean {
      if (!w || !level) return false;
      if (dirty || !readAt) return true;
      const c = centreOf(w);
      if (Math.hypot(c.x - readAt.x, c.y - readAt.y) >= o.tuning.zoneMovePx) return true;
      if (!physics) return false;
      // P3 A1: a body moving far from him needs its zone read, and one that has come to rest gives its zone back.
      const movers = moversOf(physics);
      return strikeZonesDue(movers, zoneOf(w), readStrikes, strikeT) || (readStrikes.length > 0 && strikeZones(movers, zoneOf(w), strikeT).length === 0);
    },
    /**
     * Reads the zone and makes its words live (in the task after the frame: reads
     * layout): plan the desired matter first, then reconcile exact matches in the solver.
     * Retain unchanged bodies, and remember cracked attachments and cut boundaries.
     */
    read(physics: Physics, level: Level, w: Wizard, emPx: number) {
      const t0 = performance.now();
      lettersPending = false;
      const plannedLive = new Map<string, LiveWord>();
      physics.activateMatter((activation) => {
        o.ink?.reset(); // the run cap is per read of the zone
        const strikes = strikeZones(moversOf(physics), zoneOf(w), strikeT);
        readStrikes = strikes;
        // His zone's words, then the strike zones' (P3 A1): the cap grows with the bodies moving, never with the page.
        const cap = o.tuning.maxPieces + strikes.length * strikeT.strikePieces;
        // One group per zone, his first; each zone is admitted against its own budget, so his never crowds a strike's out.
        const groups = wordsIn(level, w, strikes);
        const budgets = [o.tuning.maxPieces, ...strikes.map(() => strikeT.strikePieces)];
        const words = groups.flat();
        if (strikes.length > 0) { counts.strikeReads++; counts.strikeWords += groups.slice(1).reduce((n, g) => n + g.length, 0); }
        const wanted: LiveWord[] = [];
        const containedWords = new Set<string>();
        // The preview kinds are built only into preview builds (ADR-028); letters are in release (B1).
        const kinds = __PHYSICS_PREVIEW__ ? ZONE_KINDS.filter((k) => k.on(o)) : o.letters ? [LETTERS] : [];
        // Letters measured this read (B1): a word past the budget stays whole until a later read.
        if (letterGeneration !== generation) { letterCache.clear(); letterGeneration = generation; }
        const budget: LetterBudget = { left: LETTER_LIMITS.measuresPerRead };
        const lettersOf = (word: LiveWord, gen: number, sx: number, sy: number): LiveWord[] | null => {
          const key = `${word.key}@${sx},${sy}`;
          const cached = letterCache.get(key);
          if (cached !== undefined) return cached;
          const found = letterAtoms(word, gen, sx, sy, budget);
          // Each letter on its own ink: an "o" is lower than the "S" before it.
          const atoms = Array.isArray(found) ? found.map(({ ink: _whole, ...a }) => {
            const el = a.ranges[0]?.startContainer.parentElement;
            const ink = el && a.snapshot.text && o.ink ? wordInk(a.key, () => o.ink!.trim(el, a.snapshot.text!, a.box.h)) : null;
            return ink ? { ...a, ink } : a;
          }) : found;
          if (atoms === "later") { lettersPending = true; return null; }
          letterCache.set(key, atoms);
          return atoms;
        };
        const z: ZoneRead | null = kinds.length > 0
          ? { o, activation, level, w, emPx, words, wanted, plannedLive, containedWords, zoneOf, centreOf, materialPhysics, generation: () => generation, cracked, letterAtoms: lettersOf, remaining: 0 }
          : null;
        for (const k of kinds) if (k.phase === "surface") k.admit(z!);
        const remaining = cap - plannedLive.size;
        // Each zone's words in turn, each up to its own budget: what one leaves unused isn't passed on.
        let upTo = -plannedLive.size;
        groups.forEach((group, i) => {
          upTo = Math.min(remaining, upTo + budgets[i]!);
          if (z) { z.words = group; z.remaining = Math.max(0, upTo); }
          for (const k of kinds) if (k.phase === "line") k.admit(z!);
          if (!kinds.some((k) => k.replacesWords)) wanted.push(...group.slice(0, Math.max(0, upTo - wanted.length)));
          upTo = wanted.length;
        });
        const byLine = new Map<number, LiveWord[]>();
        for (const x of wanted) byLine.set(x.line, [...(byLine.get(x.line) ?? []), x]);
        for (const line of [...byLine.keys()].sort((a, b) => a - b)) {
          const words = byLine.get(line)!.sort((a, b) => a.box.x - b.box.x);
          let run: LiveWord[] = [];
          const flush = () => {
            if (run.length === 0) return;
            const { atoms, assembly } = matterOf(run, materialPhysics, o.tuning);
            const id = activation.addCompound(atoms, run.map((x) => isRuleSource(x.source) || !cracked.has(x.key)), assembly);
            if (id !== null) for (const x of run) plannedLive.set(x.key, x);
            run = [];
          };
          for (const x of words) {
            const prev = run.at(-1);
            if (prev && (x.box.x - (prev.box.x + prev.box.w) > o.tuning.neighbourGapEm * emPx ||
                (!isRuleSource(x.source) && cutPairs.has(pairKey(prev.key, x.key))) ||
                ((o.letters || isRuleSource(x.source)) && (prev.group !== x.group || prev.interval.end !== x.interval.start)))) flush();
            run.push(x);
          }
          flush();
        }
      });
      live.clear();
      for (const [key, word] of plannedLive) live.set(key,word);
      // Words still waiting for their letters are read again next time, a budget at a time.
      dirty = lettersPending;
      readAt = centreOf(w);
      counts.reads++;
      counts.lastReadMs = performance.now() - t0;
    },
    /** The live words now, as the ledger sees them (claimGrab takes them out as it claims). */
    live: (): Map<string, LiveAtom> => live,
    /**
     * This step's piece events (inside the frame, the step they happen): cracks and cuts
     * remembered; words that came off are claimed for their body (L1) and handed back to
     * open their holes now (L2); a split moves words, and their claims, to the new body.
     */
    take(events: readonly PieceEvent[]): { loosened: Loosened[]; splits: { from: number; body: number }[]; refused: number[] } {
      const loosened: Loosened[] = [];
      const splits: { from: number; body: number }[] = [];
      /** Loose bodies whose words can't leave the page (claimed elsewhere, or their text changed): the caller drops them. */
      const refused: number[] = [];
      for (const e of events) {
        if (e.kind === "cracked") {
          cracked.add(e.atom);
          counts.cracked++;
        } else if (e.kind === "cut") {
          cutPairs.add(pairKey(e.a, e.b));
          counts.cut++;
        } else if (e.kind === "loose") {
          const words = e.atoms.map((k) => live.get(k));
          if (words.some((x) => x === undefined) || !claimLoose(o.ledger, live, pieceObj(e.id), e.atoms)) {
            refused.push(e.id);
            dirty = true; // read the zone again: the page there isn't what it was
            continue;
          }
          loose.set(e.id, words as LiveWord[]);
          counts.freed += words.length;
          loosened.push({ body: e.id, words: words as LiveWord[], ...(e.batch !== undefined ? { batch: e.batch } : {}) });
        } else if (e.kind === "split") {
          const from = loose.get(e.from);
          // Split off a body that was refused (this step or before): refused too, never an orphan.
          if (!from) {
            refused.push(e.id);
            continue;
          }
          const keys = new Set(e.atoms);
          const moving = from.filter((x) => keys.has(x.key));
          loose.set(e.from, from.filter((x) => !keys.has(x.key)));
          loose.set(e.id, moving);
          o.ledger.move(pieceObj(e.from), pieceObj(e.id), (x) => moving.some((w) => w.interval.block === x.block && w.interval.start === x.start));
          counts.split++;
          splits.push({ from: e.from, body: e.id });
        }
      }
      return { loosened, splits, refused };
    },
    /** The words a loose body carries. */
    wordsOf: (body: number): LiveWord[] => loose.get(body) ?? [],
    /** A loose body healed (L8): its words are the page's again, its claim released. */
    healed(body: number) {
      for (const x of loose.get(body) ?? []) cracked.delete(x.key);
      loose.delete(body);
      o.ledger.release(pieceObj(body));
      counts.healed++;
      dirty = true;
    },
    /**
     * The atoms the engine may break off now (finding 1): live words whose source is
     * intact and whose claim is free, while our sheet is there. A word that failed its
     * checks has the zone read again. DOM reads only, never layout: inside the frame.
     */
    admissible(sheet: boolean): Set<string> {
      const candidates = [...live.values()].filter((w) => isPaintSource(w.source) ? !(o.structureFrames && dirty && w.source.frame) && o.paintAvailable?.(w.source) !== false && o.imageAvailable?.(w.source.el) !== false : !isImageSource(w.source) || o.imageAvailable?.(w.source.el) !== false);
      const { admissible, failed } = admissibleOf(candidates, { ledger: o.ledger, sheet, generation });
      if (failed.length > 0) dirty = true;
      return admissible;
    },
    /** Exact cached source-rectangle costs (no layout reads); malformed geometry is inadmissible. */
    rectCosts(admissible: Set<string>): Map<string, number> {
      const costs = new Map<string, number>();
      for (const key of admissible) {
        const word = live.get(key);
        if (!word || !word.rects.length || !word.rects.every(validHoleRect)) admissible.delete(key);
        else costs.set(key, isPaintSource(word.source) ? 0 : isImageSource(word.source) ? 1 : word.rects.length);
      }
      return costs;
    },
    /** Surface cohorts publish one mask, not one per tile. Paint has no pooled catcher. */
    rectGroups(admissible: ReadonlySet<string>): Map<string, string> {
      const groups = new Map<string, string>();
      for (const key of admissible) {
        const source = live.get(key)?.source;
        if (source && (isImageSource(source) || isPaintSource(source))) groups.set(key, `surface:${source.group}`);
      }
      return groups;
    },
    /** The page changed in a way that can move words (a mutation, a resize, a style or font change): no word read before may break until read again. */
    geometryChanged() {
      generation++;
      dirty = true;
    },
    /** A loose body that couldn't be published (finding 1, step 3): its words aren't its, its claim goes, the zone is read again. */
    unloose(body: number) {
      const words = loose.get(body) ?? [];
      loose.delete(body);
      o.ledger.release(pieceObj(body));
      counts.freed -= words.length;
      counts.aborted++;
      dirty = true;
    },
    /** A hole opened or closed (a grab's): the zone is read again. */
    holesChanged() {
      dirty = true;
    },
    /**
     * A new layout epoch (L7: the page really reflowed): attached compounds go, breakage
     * resets, the zone is read again. Loose bodies keep their shape (props.ts heals those
     * the law says heal).
     */
    newEpoch(physics: Physics | null, rigid: ReadonlyMap<string, Shift> = new Map()) {
      dropCompounds(physics);
      live.clear();
      // P3 A2: breakage stays with the blocks that only shifted; the rest resets.
      for (const k of [...cracked]) if (!keptKey(k, rigid)) cracked.delete(k);
      for (const k of [...cutPairs]) if (!k.split("|").every((w) => keptKey(w, rigid))) cutPairs.delete(k);
      wordsOfBlock.clear();
      wordsReading = null;
      inkOfWord.clear();
      readAt = null;
      dirty = true;
      counts.epoch++;
    },
    /** The words of a loose body (P3 A2), or undefined for a body that isn't one. */
    looseWords: (body: number): readonly LiveWord[] | undefined => loose.get(body),
    /**
     * Whether a loose body's words are all text still where they were read (P3 A2): the same
     * nodes, connected, the same text. Layout is not compared; the epoch decides that.
     */
    looseIntact: (body: number): boolean => (loose.get(body) ?? []).every((w) => sourceIntact({ ...w.source, generation }, generation)),
    /** Whether every atom of a loose body is a word of text (not a rule, an image or a paint tile). */
    looseText: (body: number): boolean => (loose.get(body) ?? []).every((w) => !isImageSource(w.source) && !isPaintSource(w.source) && !isRuleSource(w.source)),
    /** A loose body kept through an epoch (P3 A2): its words' sources belong to this layout now. */
    keepLoose(body: number) {
      for (const w of loose.get(body) ?? []) w.source.generation = generation;
    },
    count: () => live.size,
    status: (): PiecesStatus => ({ live: live.size, loose: loose.size, ...counts }),
  };
};

export type Pieces = ReturnType<typeof createPieces>;
