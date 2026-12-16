// Live pieces (docs/plans/physics.md, P2): graphemes in nearby words as
// dynamic bodies, welded to the page and to their neighbours on the line (the physics
// wrapper does the welding and breaking). This file keeps the zone: which graphemes are
// live, as what targets, read from the layout in the task after the frame (ADR-019),
// never inside the frame. A grapheme whose page weld breaks is handed back with its target
// for the grab path (props.ts); pieces are never saved and never reach the bag.
//
// Breakage lasts while the layout does: a rescan (setLevel) drops every piece and the
// zone is read again, its words whole. Scrolling changes nothing here.
import { REST_BLOCK_BASE, ruleBox, elementOf, graphemeAt, graphemeStarts, langOf, textBreaks, textPieces, type GrabTarget, type Reading } from "@webwiz/adapters";
import type { PiecePhysics } from "@webwiz/content";
import type { Anchor, BlockRef } from "@webwiz/protocol";
import type { PageBox } from "@webwiz/render";
import type { Level, PieceBreak, PieceState, Physics, Wizard } from "@webwiz/sim";

import { ruleChunks, ruleMaterial, type RuleChunk, type RuleMaterial } from "./rule-material";

export type PiecesOptions = {
  tuning: PiecePhysics;
  read(): Reading;
  /** The article's block for a platform's blockId (the scanner's), or null. */
  blockRefOf(blockId: number): BlockRef | null;
  ruleOwner?(box: PageBox): Element | null;
  /** Whether this exact source is already claimed (including pending grabs). */
  taken(target: GrabTarget, reading: Reading): boolean;
};

/** A live glyph: its exact source interval and its visual box, document px. */
export type LiveGlyph = { anchor: Anchor; box: PageBox; area: number; source: GlyphTarget; wordKey: string };
type GlyphTarget = GrabTarget & { anchor: Extract<Anchor, { kind: "text" }>; word: { start: number; end: number }; text: string };
const NOT_PLAIN = "a, h1, h2, h3, h4, h5, h6, sup, sub, math, .mwe-math-element, .reference, figure, table, button, input, select, textarea, label, form, audio, video, [role=button], [contenteditable]";

/** Exact normalized range, never a caret hit at the centre of a glyph. A visual
 * ligature may have overlapping boxes; ownership is still its source interval.
 * Skip split/multi-line glyphs rather than silently lift the wrong text. */
export const materialGlyph = (reading: Reading, anchor: GlyphTarget["anchor"], start: number, end: number): GlyphTarget | null => {
  const found = reading.table.resolve(anchor.block);
  const block = found.index === null ? undefined : reading.blocks[found.index];
  if (!block || start < 0 || anchor.offset !== start || end > block.text.length) return null;
  const g = graphemeAt(block.text, start, textBreaks(block));
  if (g.start !== start || g.end !== end) return null;
  const parts = textPieces(reading, anchor, start, end);
  const el = parts[0]?.node.parentElement;
  if (!el || parts.length !== 1 || !el.isConnected || !el.closest("p, dd") || el.closest(NOT_PLAIN)) return null;
  const part = parts[0]!;
  const range = reading.doc.createRange();
  range.setStart(part.node, part.start);
  range.setEnd(part.node, part.end);
  const rects = [...range.getClientRects()].filter(r => r.width > 0 && r.height > 0);
  if (rects.length !== 1) return null;
  const r = rects[0]!;
  const text = range.toString();
  if (!text || !text.trim()) return null;
  return { kind: "word", el, anchor, text, word: { start, end },
    box: { x: r.left + (reading.doc.defaultView?.scrollX ?? 0), y: r.top + (reading.doc.defaultView?.scrollY ?? 0), w: r.width, h: r.height } };
};
/** A page weld broke: the word's last state and where it was, for the grab path. */
type LiveStrip = { box: PageBox; area: number; strip: RuleChunk };
type Material = LiveGlyph | LiveStrip;
export type FreedPiece = { key: string; state: PieceState; word: Material; line: number };

export type PiecesStatus = {
  live: number;
  rules: number;
  welds: number;
  /** Words broken off the page so far (page welds broken), and neighbour welds broken. */
  freed: number;
  cut: number;
  /** Zone reads so far, and the last one's duration, ms. */
  reads: number;
  lastReadMs: number;
};

type Live = { piece: number; target: Material; line: number };

export const createPieces = (o: PiecesOptions) => {
  /** Live glyphs by word/grapheme key, and back by piece id. */
  const live = new Map<string, Live>();
  const byPiece = new Map<number, string>();
  const ruleSources = new Map<number, RuleMaterial>();
  // Local measured geometry is valid only for this level epoch. Bound caches
  // independently of page length; revisiting the same region needs no layout read.
  const wordBoxes = new Map<string, PageBox>();
  const glyphBoxes = new Map<string, LiveGlyph>();
  const cache = <T>(map: Map<string, T>, key: string, value: T) => {
    if (map.size >= 1024) map.delete(map.keys().next().value!);
    map.set(key, value);
  };
  /** Neighbour pairs whose weld broke: not welded again until the layout changes. */
  const cutPairs = new Set<string>();
  /**
   * Words on their way off the page: out of the zone from the break until their hole
   * opens (then they're taken) or the break is given up. Without this, a read in the
   * meantime (250 ms at the latency gate) would make the word live again, a second
   * body where the freed one is about to appear.
   */
  const leaving = new Set<string>();
  /** Words the grab path said aren't liftable words after all (a break given up): not live until the layout changes. */
  const notWords = new Set<string>();
  let readAt: { x: number; y: number } | null = null;
  let dirty = true;
  const freed: FreedPiece[] = [];
  const counts = { freed: 0, cut: 0, reads: 0, lastReadMs: 0 };
  const pairKey = (a: string, b: string) => (a < b ? `${a}|${b}` : `${b}|${a}`);

  const centreOf = (w: Wizard) => ({ x: w.x + w.w / 2, y: w.y + w.h / 2 });

  /** Word segmenters by language, and each block's words (normalized offsets), segmented once per reading. */
  const segmenters = new Map<string, Intl.Segmenter>();
  const wordsOfBlock = new Map<number, { start: number; end: number }[]>();
  let wordsReading: Reading | null = null;
  let ink: CanvasRenderingContext2D | null = null;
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

  /**
   * Every plain word on the article's text lines in the zone, nearest the wizard
   * first: its anchor and its ink box on its line, one range per word (cheap enough to
   * read as he walks). Whether it really is a liftable word is settled at the break,
   * by the grab path's own test (props.ts).
   */
  const glyphsIn = (level: Level, w: Wizard): { key: string; target: LiveGlyph; line: number }[] => {
    const c = centreOf(w);
    const x0 = c.x - o.tuning.zoneHalfW;
    const x1 = c.x + o.tuning.zoneHalfW;
    const y0 = c.y - o.tuning.zoneHalfH;
    const y1 = c.y + o.tuning.zoneHalfH;
    const reading = o.read();
    const doc = reading.doc;
    const sx = doc.defaultView?.scrollX ?? 0;
    const sy = doc.defaultView?.scrollY ?? 0;
    const range = doc.createRange();
    ink ??= doc.createElement("canvas").getContext("2d");
    const fontByElement = new Map<Element, string>();
    type Candidate = { key: string; anchor: GlyphTarget["anchor"]; box: PageBox; start: number; end: number; line: number; graphemes: number[] };
    const candidates: Candidate[] = [];
    const out = new Map<string, { key: string; target: LiveGlyph; line: number }>();
    const startsByBlock = new Map<number, number[]>();
    for (const p of level.platformsIn(x0, y0, x1, y1)) {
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

        const anchor: GlyphTarget["anchor"] = { kind: "text", block: ref, offset: word.start };
        let b = wordBoxes.get(key);
        if (!b) {
        const parts = textPieces(reading, anchor, word.start, word.end);
        if (parts.length === 0 || parts.some((t) => t.node.parentElement?.closest(NOT_PLAIN))) continue;
        // The word's ink on this line: the rects on its first rect's line (a word broken over two lines keeps its first part).
        let box: { x0: number; y0: number; x1: number; y1: number } | null = null;
        let lineMid: number | null = null;
        for (const t of parts) {
          range.setStart(t.node, t.start);
          range.setEnd(t.node, t.end);
          for (const r of range.getClientRects()) {
            if (r.width <= 0 || r.height <= 0) continue;
            lineMid ??= r.top + r.height / 2;
            if (lineMid < r.top || lineMid > r.bottom) continue;
            box = box ? { x0: Math.min(box.x0, r.left), y0: Math.min(box.y0, r.top), x1: Math.max(box.x1, r.right), y1: Math.max(box.y1, r.bottom) } : { x0: r.left, y0: r.top, x1: r.right, y1: r.bottom };
          }
        }
        if (!box) continue;
        b = { x: box.x0 + sx, y: box.y0 + sy, w: box.x1 - box.x0, h: box.y1 - box.y0 };
        cache(wordBoxes, key, b);
        }
        if (b.x < x0 || b.x + b.w > x1 || b.y < y0 || b.y + b.h > y1) continue;
        let starts = startsByBlock.get(found.index);
        if (!starts) {
          starts = graphemeStarts(block.text, textBreaks(block));
          starts.push(block.text.length);
          startsByBlock.set(found.index, starts);
        }
        candidates.push({ key, anchor, box: b, start: word.start, end: word.end, graphemes: starts, line: p.id });
      }
    }
    range.detach();
    const d = (box: PageBox) => Math.hypot(box.x + box.w / 2 - c.x, box.y + box.h / 2 - c.y);
    candidates.sort((a, b) => d(a.box) - d(b.box) || (a.key < b.key ? -1 : 1));
    // Measure the nearby words first; only expand enough to fill the *existing*
    // attached-body budget. Don't give a far-off letter a physics body.
    for (const word of candidates) {
      if (out.size >= o.tuning.maxPieces) break;
      for (let i = 0; i < word.graphemes.length - 1; i++) {
        const start = word.graphemes[i]!, end = word.graphemes[i + 1]!;
        if (start < word.start || end > word.end) continue;
        const key = `${word.key}:${start}`;
        if (out.has(key) || leaving.has(key) || notWords.has(key)) continue;
        const old = glyphBoxes.get(key);
        if (old && old.source.el.isConnected) {
          if (!o.taken(old.source, reading)) out.set(key, { key, target: old, line: word.line });
          if (out.size >= o.tuning.maxPieces) break;
          continue;
        }
        const source = materialGlyph(reading, { ...word.anchor, offset: start }, start, end);
        if (!source || source.box.y + source.box.h / 2 < word.box.y || source.box.y + source.box.h / 2 > word.box.y + word.box.h || o.taken(source, reading)) continue;
        const b = source.box;
        let area = b.w * b.h;
        if (ink) {
          let font = fontByElement.get(source.el);
          if (!font) {
            const style = doc.defaultView?.getComputedStyle(source.el);
            font = style ? `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}` : "16px sans-serif";
            fontByElement.set(source.el, font);
          }
          ink.font = font;
          const metrics = ink.measureText(source.text);
          const estimate = (metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight) * (metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent);
          if (Number.isFinite(estimate) && estimate > 0) area = Math.min(area, Math.max(area * 0.25, estimate));
        }
        const target: LiveGlyph = { source, anchor: source.anchor, box: b, area, wordKey: word.key };
        cache(glyphBoxes, key, target);
        out.set(key, { key, target, line: word.line });
        if (out.size >= o.tuning.maxPieces) break;
      }
    }
    return [...out.values()];
  };

  const stripsIn = (level: Level, w: Wizard): { key: string; target: LiveStrip; line: number }[] => {
    const c = centreOf(w), x0 = c.x - o.tuning.zoneHalfW, x1 = c.x + o.tuning.zoneHalfW;
    const out: { key: string; target: LiveStrip; line: number }[] = [];
    const win = o.read().doc.defaultView;
    if (!win || !o.ruleOwner) return out;
    for (const p of level.platformsIn(x0, c.y - o.tuning.zoneHalfH, x1, c.y + o.tuning.zoneHalfH)) {
      if (p.kind !== "rule") continue;
      let source = ruleSources.get(p.id);
      if (!source) {
        const read = ruleMaterial(p, o.ruleOwner(ruleBox(p)), win);
        if (!read) continue;
        ruleSources.set(p.id, source = read);
      }
      if (!source.el.isConnected) continue;
      const spans = level.piecesOf(p);
      for (const strip of ruleChunks(source, o.tuning.stripChunkPx, x0, x1)) {
        const key = `rule:${p.id}:${strip.index}`;
        if (leaving.has(key) || notWords.has(key) || !spans.some(([a,b]) => strip.box.x >= a - 0.01 && strip.box.x + strip.box.w <= b + 0.01)) continue;
        out.push({ key, target: { strip, box: strip.box, area: strip.box.w * strip.box.h }, line: p.id });
      }
    }
    return out.sort((a,b) => Math.hypot(a.target.box.x + a.target.box.w/2 - c.x, a.target.box.y - c.y) -
      Math.hypot(b.target.box.x + b.target.box.w/2 - c.x, b.target.box.y - c.y) || a.target.strip.index - b.target.strip.index);
  };

  return {
    /** Whether the zone needs reading again (cheap: inside the frame). */
    due(w: Wizard | null, level: Level | null): boolean {
      if (!w || !level) return false;
      if (dirty || !readAt) return true;
      const c = centreOf(w);
      return Math.hypot(c.x - readAt.x, c.y - readAt.y) >= o.tuning.zoneMovePx;
    },
    /**
     * Reads the zone and makes its words live (in the task after the frame: reads
     * layout). Words that left the zone stop being live; live ones keep their welds.
     */
    read(physics: Physics, level: Level, w: Wizard, emPx: number) {
      const t0 = performance.now();
      dirty = false;
      readAt = centreOf(w);
      const strips = stripsIn(level, w).slice(0, o.tuning.maxRulePieces);
      const wanted: { key: string; target: Material; line: number }[] = [...strips, ...glyphsIn(level, w).slice(0, Math.max(0, o.tuning.maxPieces - strips.length))];
      const keys = new Set(wanted.map((x) => x.key));
      for (const [key, l] of live) {
        if (keys.has(key) || leaving.has(key) || physics.linkedToLoose(l.piece)) continue;
        physics.removePiece(l.piece);
        live.delete(key);
        byPiece.delete(l.piece);
      }
      for (const x of wanted) {
        if (live.has(x.key)) continue;
        const b = x.target.box;
        const piece = physics.addPiece({ x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h, surface: x.line, area: x.target.area, grain: "strip" in x.target ? "strip" : "glyph" });
        if (piece === null) break;
        live.set(x.key, { piece, target: x.target, line: x.line });
        byPiece.set(piece, x.key);
      }
      // Neighbours: next to each other on the same line, a gap of at most neighbourGapEm.
      const byLine = new Map<number, string[]>();
      for (const x of wanted) if (live.has(x.key)) byLine.set(x.line, [...(byLine.get(x.line) ?? []), x.key]);
      for (const keysOnLine of byLine.values()) {
        keysOnLine.sort((a, b) => live.get(a)!.target.box.x - live.get(b)!.target.box.x);
        for (let i = 1; i < keysOnLine.length; i++) {
          const a = live.get(keysOnLine[i - 1]!)!;
          const b = live.get(keysOnLine[i]!)!;
          const gap = b.target.box.x - (a.target.box.x + a.target.box.w);
          if (gap > o.tuning.neighbourGapEm * emPx || cutPairs.has(pairKey(keysOnLine[i - 1]!, keysOnLine[i]!))) continue;
          if ("strip" in a.target || "strip" in b.target) {
            if ("strip" in a.target && "strip" in b.target && Math.abs(a.target.strip.index - b.target.strip.index) === 1)
              physics.weldPieces(a.piece, b.piece, "strip");
            continue;
          }
          const aa = a.target.source, bb = b.target.source;
          const sameWord = a.target.wordKey === b.target.wordKey;
          if (aa.anchor.block.fp !== bb.anchor.block.fp || aa.anchor.block.occ !== bb.anchor.block.occ) continue;
          const [lo, hi] = aa.word.start < bb.word.start ? [aa.word, bb.word] : [bb.word, aa.word];
          // Never bridge a missing letter (including a previously grabbed one).
          if (sameWord && lo.end !== hi.start) continue;
          if (!sameWord) {
            const reading = o.read();
            const found = reading.table.resolve(aa.anchor.block);
            const text = found.index === null ? null : reading.blocks[found.index]?.text;
            if (text == null || !/^\s+$/.test(text.slice(lo.end, hi.start))) continue;
          }
          physics.weldPieces(a.piece, b.piece, sameWord ? "glyph" : "neighbour");
        }
      }
      counts.reads++;
      counts.lastReadMs = performance.now() - t0;
    },
    /** This step's broken welds (from physics.takeBreaks): freed words wait for the grab path. */
    broke(breaks: readonly PieceBreak[]) {
      for (const b of breaks) {
        if (b.kind === "neighbour") {
          const ka = byPiece.get(b.a);
          const kb = byPiece.get(b.b);
          if (ka && kb) cutPairs.add(pairKey(ka, kb));
          counts.cut++;
          continue;
        }
        const key = byPiece.get(b.piece.id);
        if (!key) continue;
        const l = live.get(key)!;
        if (leaving.has(key)) continue;
        leaving.add(key);
        freed.push({ key, state: b.piece, word: l.target, line: l.line });
      }
    },
    /** Resolve the pending fracture exactly once. Refusal leaves the page intact;
     * successful conversion retains the Planck body in the prop map. */
    left(physics: Physics | null, key: string, committed: boolean, notWord = false) {
      const l = live.get(key);
      leaving.delete(key);
      if (l && committed) {
        live.delete(key);
        byPiece.delete(l.piece);
        counts.freed++;
      } else if (l && notWord) {
        physics?.removePiece(l.piece);
        live.delete(key);
        byPiece.delete(l.piece);
      } else if (l) {
        physics?.cancelBreak(l.piece);
      }
      if (notWord) notWords.add(key);
      dirty = true;
    },
    /** The freed words waiting for the grab path (and forgets them). */
    takeFreed: (): FreedPiece[] => freed.splice(0),
    hasFreed: () => freed.length > 0,
    /** A hole opened or closed: words in it stop being live now; the zone is read again. */
    holesChanged(physics: Physics | null) {
      dirty = true;
      if (!physics) return;
      for (const [key, l] of live) {
        if ("strip" in l.target || !o.taken(l.target.source, o.read())) continue;
        physics.removePiece(l.piece);
        live.delete(key);
        byPiece.delete(l.piece);
      }
    },
    /** The layout changed (a rescan): every piece goes, breakage resets, the zone is read again. */
    reset(physics: Physics | null) {
      for (const l of live.values()) physics?.removePiece(l.piece);
      live.clear();
      byPiece.clear();
      cutPairs.clear();
      leaving.clear();
      notWords.clear();
      wordsOfBlock.clear();
      ruleSources.clear();
      wordBoxes.clear();
      glyphBoxes.clear();
      wordsReading = null;
      freed.length = 0;
      readAt = null;
      dirty = true;
    },
    count: () => live.size,
    status: (physics: Physics | null): PiecesStatus => ({ live: live.size, rules: [...live.values()].filter(v => "strip" in v.target).length, welds: physics?.pieceCount().welds ?? 0, ...counts }),
  };
};

export type Pieces = ReturnType<typeof createPieces>;
