// Live pieces (docs/plans/physics.md, P1): the words in a zone around the wizard as
// dynamic bodies, welded to the page and to their neighbours on the line (the physics
// wrapper does the welding and breaking). This file keeps the zone: which words are
// live, as what targets, read from the layout in the task after the frame (ADR-019),
// never inside the frame. A word whose page weld breaks is handed back with its target
// for the grab path (props.ts); pieces are never saved and never reach the bag.
//
// Breakage lasts while the layout does: a rescan (setLevel) drops every piece and the
// zone is read again, its words whole. Scrolling changes nothing here.
import { REST_BLOCK_BASE, elementOf, langOf, textPieces, type Reading } from "@webwiz/adapters";
import type { PiecePhysics } from "@webwiz/content";
import type { Anchor, BlockRef } from "@webwiz/protocol";
import type { PageBox } from "@webwiz/render";
import type { Level, PieceBreak, PieceState, Physics, Wizard } from "@webwiz/sim";

export type PiecesOptions = {
  tuning: PiecePhysics;
  read(): Reading;
  /** The article's block for a platform's blockId (the scanner's), or null. */
  blockRefOf(blockId: number): BlockRef | null;
  /** Whether a box is already in a hole. */
  taken(box: PageBox): boolean;
};

/** A live word: its text anchor (the word's first character) and its ink box on its line, document px. */
export type LiveWord = { anchor: Anchor; box: PageBox; area: number };
/** A page weld broke: the word's last state and where it was, for the grab path. */
export type FreedPiece = { key: string; state: PieceState; word: LiveWord; line: number };

export type PiecesStatus = {
  live: number;
  welds: number;
  /** Words broken off the page so far (page welds broken), and neighbour welds broken. */
  freed: number;
  cut: number;
  /** Zone reads so far, and the last one's duration, ms. */
  reads: number;
  lastReadMs: number;
};

type Live = { piece: number; target: LiveWord; line: number };

export const createPieces = (o: PiecesOptions) => {
  /** Live words by key (block fingerprint, copy and start offset), and back by piece id. */
  const live = new Map<string, Live>();
  const byPiece = new Map<number, string>();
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
  /** Not a plain word (a link, a heading, a footnote mark, a formula): not live in P1. */
  const NOT_PLAIN = "a, h1, h2, h3, h4, h5, h6, sup, sub, math, .mwe-math-element, .reference, figure, table";

  /**
   * Every plain word on the article's text lines in the zone, nearest the wizard
   * first: its anchor and its ink box on its line, one range per word (cheap enough to
   * read as he walks). Whether it really is a liftable word is settled at the break,
   * by the grab path's own test (props.ts).
   */
  const wordsIn = (level: Level, w: Wizard): { key: string; target: LiveWord; line: number }[] => {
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
    const out = new Map<string, { key: string; target: LiveWord; line: number }>();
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
        if (out.has(key) || leaving.has(key) || notWords.has(key)) continue;
        const anchor: Anchor = { kind: "text", block: ref, offset: word.start };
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
        const b: PageBox = { x: box.x0 + sx, y: box.y0 + sy, w: box.x1 - box.x0, h: box.y1 - box.y0 };
        if (b.x < x0 || b.x + b.w > x1 || b.y < y0 || b.y + b.h > y1 || o.taken(b)) continue;
        // Keep collision bounds separate from estimated ink area. Canvas metrics
        // approximate the visible glyph extent, not a pixel readback.
        const parent = parts[0]?.node.parentElement;
        let area = live.get(key)?.target.area ?? b.w * b.h;
        if (!live.has(key) && ink && parent) {
          let font = fontByElement.get(parent);
          if (!font) {
            const style = doc.defaultView?.getComputedStyle(parent);
            font = style ? `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}` : "16px sans-serif";
            fontByElement.set(parent, font);
          }
          ink.font = font;
          const metrics = ink.measureText(block.text.slice(word.start, word.end));
          const estimate = (metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight) * (metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent);
          if (Number.isFinite(estimate) && estimate > 0) area = Math.min(area, Math.max(area * 0.25, estimate));
        }
        out.set(key, { key, target: { anchor, box: b, area }, line: p.id });
      }
    }
    range.detach();
    const d = (t: LiveWord) => Math.hypot(t.box.x + t.box.w / 2 - c.x, t.box.y + t.box.h / 2 - c.y);
    return [...out.values()].sort((a, b) => d(a.target) - d(b.target) || (a.key < b.key ? -1 : 1));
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
      const wanted = wordsIn(level, w).slice(0, o.tuning.maxPieces);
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
        const piece = physics.addPiece({ x: b.x + b.w / 2, y: b.y + b.h / 2, w: b.w, h: b.h, surface: x.line, area: x.target.area });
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
          physics.weldPieces(a.piece, b.piece);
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
    holesChanged(physics: Physics | null, inHole: (x: number, y: number) => boolean) {
      dirty = true;
      if (!physics) return;
      for (const [key, l] of live) {
        const b = l.target.box;
        if (!inHole(b.x + b.w / 2, b.y + b.h / 2)) continue;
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
      wordsReading = null;
      freed.length = 0;
      readAt = null;
      dirty = true;
    },
    count: () => live.size,
    status: (physics: Physics | null): PiecesStatus => ({ live: live.size, welds: physics?.pieceCount().welds ?? 0, ...counts }),
  };
};

export type Pieces = ReturnType<typeof createPieces>;
