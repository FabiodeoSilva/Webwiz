// Resolving an anchor's block in this reading of the page: ADR-001's backup ladder,
// as built for spike S11 (extension doc, ADR-020). Pure: the caller passes the blocks
// it has read, and gets back an index into them, local to this reading (week 2
// ruling 2: block numbers never leave it).
//
// Steps 1, 2 and 6 now. Steps 3–5 (same section and position with similar text, a
// fuzzy search for the quote, the section heading alone) arrive with S11's revision
// test, the first thing that needs them; until then a block they would find is lost.
import { hash53 } from "./hash.js";
import type { NormBlock } from "./normalize.js";
import type { BlockRef } from "./types.js";

export type Confidence = "high" | "medium" | "low" | "lost";

export type Resolution =
  | { index: number; confidence: "high"; step: 1 | 2 }
  | { index: null; confidence: "lost"; step: 6 };

export type BlockTable = {
  readonly size: number;
  resolve(ref: BlockRef): Resolution;
};

type Readable = Pick<NormBlock<unknown>, "index" | "text" | "occ" | "key">;

/**
 * Indexes one reading's blocks for resolving: by stable name (only names no other
 * block shares) and by text hash plus copy number. Built on demand, when something
 * needs a durable anchor (a save, later a message), never per frame.
 */
export const blockTable = (blocks: readonly Readable[]): BlockTable => {
  const byKey = new Map<string, number | null>(); // null: shared by two blocks, so not a stable name
  const byText = new Map<string, number>();
  for (const b of blocks) {
    if (b.key !== undefined) byKey.set(b.key, byKey.has(b.key) ? null : b.index);
    byText.set(`${hash53(b.text)}:${b.occ}`, b.index);
  }
  return {
    size: blocks.length,
    resolve: (ref) => {
      const named = ref.key === undefined ? undefined : byKey.get(ref.key);
      if (typeof named === "number") return { index: named, confidence: "high", step: 1 };
      const exact = byText.get(`${ref.fp}:${ref.occ}`);
      if (exact !== undefined) return { index: exact, confidence: "high", step: 2 };
      return { index: null, confidence: "lost", step: 6 };
    },
  };
};

// Intl.Segmenter is deterministic for a given ICU version and needs no DOM.
const segmenter = new Intl.Segmenter("und", { granularity: "grapheme" });

/**
 * Where each grapheme (a user-perceived character: a surrogate pair, a letter with
 * its combining marks, an emoji sequence) starts, in UTF-16 code units. Anchors land
 * on these: half a character can't be stood on or pointed at.
 */
export const graphemeStarts = (text: string): number[] => Array.from(segmenter.segment(text), (s) => s.index);

/** The start of the grapheme `offset` is in; the end of the text stays the end. */
export const snapToGrapheme = (text: string, offset: number): number => {
  if (offset >= text.length) return text.length;
  let start = 0;
  for (const s of segmenter.segment(text)) {
    if (s.index > offset) break;
    start = s.index;
  }
  return start;
};
