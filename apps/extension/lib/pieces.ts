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
import { REST_BLOCK_BASE, elementOf, graphemeStarts, langOf, textPieces, type GrabTarget, type Reading } from "@webwiz/adapters";
import { DEFAULT_PROP_PHYSICS, type PiecePhysics, type PropPhysics } from "@webwiz/content";
import type { Anchor, BlockRef, PropSnapshot } from "@webwiz/protocol";
import { validHoleRect, type PageBox } from "@webwiz/render";
import type { HoleRect, Level, MatterAssembly, MatterContainment, PieceEvent, Physics, Platform, Solid, Wizard } from "@webwiz/sim";
import { claimLoose, type Interval, type Ledger, type LiveAtom } from "./ledger";
import { admissibleOf, isImageSource, isPaintSource, isRuleSource, recordSource, sourceIntact, type SourceRecord, type PaintSourceRecord } from "./source";
import { matterOf } from "./matter";
import { measureImage } from "./image-pieces";
import { frameSupportNetwork, type FrameCohort } from "./frame-support";
import { measurePaint, paintBonds } from "./paint-pieces";
import { planFrameContainment } from "./frame-containment";
import { measureRule } from "./rule-pieces";

export type PiecesOptions = {
  tuning: PiecePhysics;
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
};

/** A live word: everything it needs to leave the page without reading layout. */
export type LiveWord = LiveAtom & {
  anchor: Anchor;
  /** Its ink box on its line, document px. */
  box: PageBox;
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

/** Turn a safe, single-node, left-to-right plain word into its actual glyph
 * boxes. No guessing equal widths, no splitting a shaped/overlapping cluster.
 * Null means retain P1 word behavior. Normalized/source offsets must match
 * exactly, and every letter is measured before any of them is published. */
export const letterAtoms = (word: LiveWord, generation: number, sx: number, sy: number): LiveWord[] | null => {
  const text = word.snapshot.text;
  const range = word.ranges[0];
  if (!text || text.length < 2 || text.length > 20 || !/^[A-Za-z0-9]+$/.test(text) ||
      word.snapshot.style?.dir === "rtl" || word.ranges.length !== 1 || word.rects.length !== 1 ||
      !range || range.startContainer !== range.endContainer || range.startContainer.nodeType !== 3 ||
      range.toString() !== text || range.endOffset - range.startOffset !== text.length ||
      word.interval.end - word.interval.start !== text.length || word.anchor.kind !== "text") return null;
  const starts = graphemeStarts(text);
  const result: LiveWord[] = [];
  for (let i = 0; i < starts.length; i++) {
    const start = starts[i]!, end = starts[i + 1] ?? text.length;
    const glyph = range.cloneRange();
    glyph.setStart(range.startContainer, range.startOffset + start);
    glyph.setEnd(range.startContainer, range.startOffset + end);
    const rects = [...glyph.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (rects.length !== 1) return null;
    const r = rects[0]!;
    const b = { x: r.left + sx, y: r.top + sy, w: r.width, h: r.height };
    if (!validHoleRect(b) || Math.abs(b.y - word.box.y) > 0.5 || Math.abs(b.h - word.box.h) > 0.5 ||
        b.x < word.box.x - 0.5 || b.x + b.w > word.box.x + word.box.w + 0.5) return null;
    const prev = result.at(-1);
    if (prev && b.x < prev.box.x + prev.box.w - 0.5) return null;
    const offset = word.interval.start + start;
    const source = recordSource([glyph], generation);
    result.push({
      ...word, group: word.key, key: `${word.interval.block}:${offset}`,
      interval: { block: word.interval.block, start: offset, end: word.interval.start + end },
      anchor: { ...word.anchor, offset }, box: b, ranges: [glyph], rects: [b], source,
      unchanged: () => sourceIntact(source, generation),
      snapshot: { ...word.snapshot, text: text.slice(start, end), w: word.snapshot.w * b.w / word.box.w, h: word.snapshot.h * b.h / word.box.h },
    });
  }
  return result.length > 1 ? result : null;
};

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
};

/** The ledger's owner for a loose body. */
export const pieceOwner = (body: number) => `piece:${body}`;

export const createPieces = (o: PiecesOptions) => {
  /** Live (attached) words by key (block fingerprint, copy and start offset). */
  const live = new Map<string, LiveWord>();
  const materialPhysics = o.propPhysics ?? DEFAULT_PROP_PHYSICS;
  /** Words whose attachment cracked, and neighbour pairs cut: kept until the layout changes. */
  const cracked = new Set<string>();
  const cutPairs = new Set<string>();
  /** The words each loose body carries (for splits and heals). */
  const loose = new Map<number, LiveWord[]>();
  let readAt: { x: number; y: number } | null = null;
  let dirty = true;
  /** The geometry generation (finding 6): moves on with every mutation, resize or style change the game sees. */
  let generation = 0;
  const counts = { freed: 0, cracked: 0, cut: 0, split: 0, healed: 0, aborted: 0, epoch: 0, reads: 0, lastReadMs: 0 };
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

  /**
   * Every plain word on the article's text lines in the zone, nearest the wizard first,
   * measured for leaving: one range per text piece, its rects, its look. A word a claim
   * covers (L1) or that is in a hole isn't live, nor is one broken over two lines.
   */
  const wordsIn = (level: Level, w: Wizard): LiveWord[] => {
    const c = centreOf(w);
    const z = zoneOf(w);
    const reading = o.read();
    const doc = reading.doc;
    const sx = doc.defaultView?.scrollX ?? 0;
    const sy = doc.defaultView?.scrollY ?? 0;
    const out = new Map<string, LiveWord>();
    for (const p of level.platformsIn(z.x, z.y, z.x + z.w, z.y + z.h)) {
      if (p.kind !== "line" || p.blockId < 0 || p.blockId >= REST_BLOCK_BASE || p.charEnd <= p.charStart) continue;
      const ref = o.blockRefOf(p.blockId);
      if (!ref) continue;
      const found = reading.table.resolve(ref);
      const block = found.index === null ? undefined : reading.blocks[found.index];
      if (!block || found.index === null) continue;
      const el = elementOf(reading, { kind: "text", block: ref, offset: p.charStart });
      for (const word of blockWords(reading, found.index, block.text, el ? langOf(el) : "")) {
        if (word.end <= p.charStart || word.start < p.charStart || word.start >= p.charEnd) continue;
        const key = `${ref.fp}:${ref.occ}:${word.start}`;
        const interval: Interval = { block: `${ref.fp}:${ref.occ}`, start: word.start, end: word.end };
        if (out.has(key) || (!o.letters && o.ledger.ownerOf(interval) !== null)) continue;
        const anchor: Anchor = { kind: "text", block: ref, offset: word.start };
        const parts = textPieces(reading, anchor, word.start, word.end);
        if (parts.length === 0 || parts.some((t) => t.node.parentElement?.closest(NOT_PLAIN))) continue;
        const ranges: Range[] = [];
        const rects: HoleRect[] = [];
        let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
        for (const t of parts) {
          const range = doc.createRange();
          range.setStart(t.node, t.start);
          range.setEnd(t.node, t.end);
          ranges.push(range);
          for (const r of range.getClientRects()) {
            if (r.width <= 0 || r.height <= 0) continue;
            rects.push({ x: r.left + sx, y: r.top + sy, w: r.width, h: r.height });
            box = box ? { x0: Math.min(box.x0, r.left), y0: Math.min(box.y0, r.top), x1: Math.max(box.x1, r.right), y1: Math.max(box.y1, r.bottom) } : { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
          }
        }
        if (!box) continue;
        const b: PageBox = { x: box.x0 + sx, y: box.y0 + sy, w: box.x1 - box.x0, h: box.y1 - box.y0 };
        // One line only: a word broken over two lines would be one body in two places.
        if (rects.some((r) => r.y + r.h / 2 < b.y + b.h / 4 || r.y + r.h / 2 > b.y + (3 * b.h) / 4)) continue;
        if (b.x < z.x || b.x + b.w > z.x + z.w || b.y < z.y || b.y + b.h > z.y + z.h || (!o.letters && o.taken(b))) continue;
        const holder = parts[0]!.node.parentElement;
        if (!holder) continue;
        const target: GrabTarget = { kind: "word", el: holder, box: b, anchor, text: block.text.slice(word.start, word.end), word: { start: word.start, end: word.end } };
        const snapshot = o.snapshot(target, reading);
        if (!snapshot) continue;
        const source = recordSource(ranges, generation);
        const unchanged = () => sourceIntact(source, generation); // DOM only, no layout read
        out.set(key, { key, interval, unchanged, anchor, box: b, ranges, rects, snapshot, line: p.id, source, ...(p.source !== undefined ? { textSource: p.source } : {}) });
      }
    }
    const d = (t: LiveWord) => Math.hypot(t.box.x + t.box.w / 2 - c.x, t.box.y + t.box.h / 2 - c.y);
    return [...out.values()].sort((a, b) => d(a) - d(b) || (a.key < b.key ? -1 : 1));
  };

  /** Every attached compound out of the simulation (those a fracture split off too). */
  const dropCompounds = (physics: Physics | null) => {
    if (o.structureFrames) physics?.setSupportNetworks([]);
    if (o.containmentFrames) physics?.setContainments([]);
    for (const id of physics?.compounds().attached ?? []) physics!.removeCompound(id);
  };

  return {
    zoneOf,
    /** Whether the zone needs reading again (cheap: inside the frame). */
    due(w: Wizard | null, level: Level | null): boolean {
      if (!w || !level) return false;
      if (dirty || !readAt) return true;
      const c = centreOf(w);
      return Math.hypot(c.x - readAt.x, c.y - readAt.y) >= o.tuning.zoneMovePx;
    },
    /**
     * Reads the zone and makes its words live (in the task after the frame: reads
     * layout): every attached compound is rebuilt from scratch, one per run of words on
     * a line no more than neighbourGapEm apart and not cut, each word's cracked
     * attachment remembered.
     */
    read(physics: Physics, level: Level, w: Wizard, emPx: number) {
      const t0 = performance.now();
      dirty = false;
      readAt = centreOf(w);
      dropCompounds(physics);
      live.clear();
      const words = wordsIn(level, w).slice(0, o.tuning.maxPieces);
      const wanted: LiveWord[] = [];
      const containedWords = new Set<string>();
      if (o.images || o.paint) {
        const zone = zoneOf(w), c = centreOf(w);
        const solids = level.solidsIn(zone.x, zone.y, zone.x + zone.w, zone.y + zone.h);
        const distance = (s: Solid) => Math.hypot(Math.max(s.x - c.x, c.x - s.x - s.w, 0), Math.max(s.y - c.y, c.y - s.y - s.h, 0));
        let n = 0;
        const frames = o.paint && o.paintFrames?.() === true;
        const frameCohorts = new Map<number, FrameCohort[]>();
        const admit = (group: LiveWord[]) => {
          if (!group.length || n + group.length > Math.floor(o.tuning.maxPieces / 3) ||
              group.some((a) => live.has(a.key) || o.ledger.ownerOf(a.interval) !== null ||
                (isPaintSource(a.source) ? o.paintAvailable?.(a.source) === false : o.taken(a.box)))) return false;
          const { atoms, assembly } = matterOf(group, materialPhysics, o.tuning);
          const compound = physics.addCompound(atoms, undefined, assembly);
          if (compound === null) return false;
          const source = group[0]?.source;
          if (o.structureFrames && source && isPaintSource(source) && source.frame) {
            const cohorts = frameCohorts.get(source.sourceId) ?? [];
            cohorts.push({ source, compound, keys: group.map((a) => a.key) });
            frameCohorts.set(source.sourceId, cohorts);
          }
          for (const a of group) live.set(a.key, { ...a, unchanged: () => sourceIntact(a.source, generation) });
          n += group.length;
          return true;
        };
        for (const solid of solids.sort((a,b) => distance(a) - distance(b) || a.id - b.id)) {
          const el = o.imageOwner?.(solid);
          if (!el || o.imageAvailable?.(el) === false) continue;
          const image = o.images ? measureImage(el, solid, generation, emPx, materialPhysics.density.image) : [];
          const group = image.length ? image : o.paint ? measurePaint(el, solid, generation, emPx, frames, o.frameMasked?.(el) === true) : [];
          admit(group);
        }
        // Thin horizontal frame sides are one-way rule platforms. They share
        // the same paint ledger, mask, material and cohort path as solid sides.
        if (frames) {
          const rules = level.platformsIn(zone.x, zone.y, zone.x + zone.w, zone.y + zone.h).filter((p) => p.kind === "rule" && !level.holed(p));
          const d = (p: Platform) => Math.hypot(Math.max(p.x0 - c.x, c.x - p.x1, 0), p.y - c.y);
          for (const p of rules.sort((a,b) => d(a) - d(b) || a.id - b.id)) {
            if (n + 3 > Math.floor(o.tuning.maxPieces / 3)) break;
            const el = o.ruleOwner?.(p);
            if (!el || o.imageAvailable?.(el) === false) continue;
            admit(measurePaint(el, p, generation, emPx, true, o.frameMasked?.(el) === true));
          }
        }
        if (o.structureFrames) {
          const discard = (cohorts: readonly FrameCohort[]) => {
            for (const c of cohorts) {
              physics.removeCompound(c.compound);
              for (const key of c.keys) live.delete(key);
            }
          };
          const networks = [];
          const containments: MatterContainment[] = [];
          const tryContainment = (cohorts: readonly FrameCohort[]) => {
            if (!o.containmentFrames || o.detachedFrameSides?.(cohorts[0]!.source.el).length) return false;
            const shell = cohorts.flatMap((c) => c.keys.map((key) => live.get(key)!));
            const plan = planFrameContainment(shell, words, generation, (a) =>
              o.ledger.ownerOf(a.interval) === null &&
              (isPaintSource(a.source) ? o.paintAvailable?.(a.source) !== false : !live.has(a.key) && !o.taken(a.box)), letterAtoms);
            if (!plan || live.size + plan.cargo.length > o.tuning.maxPieces ||
                plan.cargo.some((w) => cracked.has(w.key))) return false;
            const release = (count: number): MatterAssembly => ({ propKind: "word",
              fracture: { mode: "release", count, threshold: { basis: "contact-attachment" } } });
            const shellAtoms = plan.shell.flatMap((w) => matterOf([w], materialPhysics, o.tuning).atoms);
            const shellId = physics.addCompound(shellAtoms, undefined, {
              ...release(shellAtoms.length), geometry: "fixtures", bonds: paintBonds(plan.shell),
            });
            if (shellId === null) return false;
            const ids: number[] = [];
            for (const w of plan.cargo) {
              const id = physics.addCompound(matterOf([w], materialPhysics, o.tuning).atoms, undefined, release(1));
              if (id === null) break;
              ids.push(id);
            }
            const next = { shell: shellId, contents: ids, cavity: plan.cavity };
            if (ids.length !== plan.cargo.length || !physics.setContainments([...containments, next])) {
              for (const id of [shellId, ...ids]) physics.removeCompound(id);
              return false;
            }
            containments.push(next);
            // New bodies have passed all validation; replace the old side
            // sensors only now. No physics step sees both representations.
            for (const c of cohorts) physics.removeCompound(c.compound);
            for (const w of plan.cargo) live.set(w.key, { ...w, unchanged: () => sourceIntact(w.source, generation) });
            for (const k of plan.wordKeys) containedWords.add(k);
            return true;
          };
          for (const cohorts of frameCohorts.values()) {
            const network = frameSupportNetwork(cohorts, o.detachedFrameSides?.(cohorts[0]!.source.el) ?? []);
            if (network) { if (!tryContainment(cohorts)) networks.push(network); }
            else discard(cohorts); // merged, unmeasured, or outside the budget: no speculative collapse
          }
          if (!physics.setSupportNetworks(networks)) {
            const attached = new Set(physics.compounds().attached);
            for (const cohorts of frameCohorts.values()) discard(cohorts.filter((c) => attached.has(c.compound)));
          }
        }
      }
      const remaining = o.tuning.maxPieces - live.size;
      if (o.rules) {
        const zone = zoneOf(w);
        const platforms = level.platformsIn(zone.x, zone.y, zone.x + zone.w, zone.y + zone.h).filter((p) => p.kind === "rule" && p.source !== undefined);
        // The scanner already knows the actual owner, including CSS borders.
        // Admit a full three-atom cohort, never partial geometry or extra budget.
        const c = centreOf(w);
        const distance = (p: Platform) => Math.hypot(Math.max(p.x0 - c.x, c.x - p.x1, 0), p.y - c.y);
        for (const p of platforms.sort((a, b) => distance(a) - distance(b) || a.id - b.id)) {
          if (wanted.length + 3 > Math.min(remaining, Math.floor(o.tuning.maxPieces / 3))) break;
          const el = o.ruleOwner?.(p);
          if (!el) continue;
          const group = measureRule(el, p, zone, generation, o.ruleMasked?.(el) ?? false, emPx);
          if (group.length !== 3 || group.some((a) => o.ledger.ownerOf(a.interval) !== null || o.taken(a.box))) continue;
          for (const a of group) wanted.push({ ...a, unchanged: () => sourceIntact(a.source, generation) });
        }
      }
      if (o.letters) {
        // Nearest whole cohorts first. Count glyphs, not words, and do not
        // admit a partial cohort just to fill the final few fixture slots.
        const view = o.read().doc.defaultView;
        for (const word of words) {
          if (containedWords.has(word.key)) continue;
          const group = letterAtoms(word, generation, view?.scrollX ?? 0, view?.scrollY ?? 0) ?? [{ ...word, group: word.key }];
          const available = group.filter((a) => o.ledger.ownerOf(a.interval) === null && !o.taken(a.box));
          if (wanted.length + available.length > remaining) continue;
          for (const a of available) wanted.push({ ...a, unchanged: () => sourceIntact(a.source, generation) });
          if (wanted.length === remaining) break;
        }
      } else wanted.push(...words.slice(0, remaining - wanted.length));
      const byLine = new Map<number, LiveWord[]>();
      for (const x of wanted) byLine.set(x.line, [...(byLine.get(x.line) ?? []), x]);
      for (const line of [...byLine.keys()].sort((a, b) => a - b)) {
        const words = byLine.get(line)!.sort((a, b) => a.box.x - b.box.x);
        let run: LiveWord[] = [];
        const flush = () => {
          if (run.length === 0) return;
          const { atoms, assembly } = matterOf(run, materialPhysics, o.tuning);
          const id = physics.addCompound(atoms, run.map((x) => isRuleSource(x.source) || !cracked.has(x.key)), assembly);
          if (id !== null) for (const x of run) live.set(x.key, x);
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
          if (words.some((x) => x === undefined) || !claimLoose(o.ledger, live, pieceOwner(e.id), e.atoms)) {
            refused.push(e.id);
            dirty = true; // read the zone again: the page there isn't what it was
            continue;
          }
          loose.set(e.id, words as LiveWord[]);
          counts.freed += words.length;
          loosened.push({ body: e.id, words: words as LiveWord[], ...(e.batch !== undefined ? { batch: e.batch } : {}) });
        } else {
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
          o.ledger.move(pieceOwner(e.from), pieceOwner(e.id), (x) => moving.some((w) => w.interval.block === x.block && w.interval.start === x.start));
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
      o.ledger.release(pieceOwner(body));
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
      o.ledger.release(pieceOwner(body));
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
    newEpoch(physics: Physics | null) {
      dropCompounds(physics);
      live.clear();
      cracked.clear();
      cutPairs.clear();
      wordsOfBlock.clear();
      wordsReading = null;
      readAt = null;
      dirty = true;
      counts.epoch++;
    },
    count: () => live.size,
    status: (): PiecesStatus => ({ live: live.size, loose: loose.size, ...counts }),
  };
};

export type Pieces = ReturnType<typeof createPieces>;
