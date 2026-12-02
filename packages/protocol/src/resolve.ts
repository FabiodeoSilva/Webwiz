// Resolving an anchor's block in this reading of the page: ADR-001's backup ladder,
// as built for spike S11 (extension doc, ADR-020). Pure: the caller passes the blocks
// it has read, and gets back an index into them, local to this reading (week 2
// ruling 2: block numbers never leave it).
//
// Steps 1, 2 and 6 now. Steps 3–5 (same section and position with similar text, a
// fuzzy search for the quote, the section heading alone) arrive with S11's revision
// test, the first thing that needs them; until then a block they would find is lost.
import { hash53 } from "./hash.js";
import { quoteOf, type NormBlock } from "./normalize.js";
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
 * block shares) and by text hash plus copy number, confirmed by the quote. Built on
 * demand, when something needs a durable anchor (a save, later a message), never
 * per frame.
 */
export const blockTable = (blocks: readonly Readable[]): BlockTable => {
  const byKey = new Map<string, number | null>(); // null: shared by two blocks, so not a stable name
  const byText = new Map<string, Readable[]>(); // a bucket: two texts can share a hash
  for (const b of blocks) {
    if (b.key !== undefined) byKey.set(b.key, byKey.has(b.key) ? null : b.index);
    const bucket = `${hash53(b.text)}:${b.occ}`;
    byText.set(bucket, [...(byText.get(bucket) ?? []), b]);
  }
  return {
    size: blocks.length,
    resolve: (ref) => {
      const named = ref.key === undefined ? undefined : byKey.get(ref.key);
      if (typeof named === "number") return { index: named, confidence: "high", step: 1 };
      // The hash alone isn't proof: the quote must match too.
      const exact = byText.get(`${ref.fp}:${ref.occ}`)?.find((b) => quoteOf(b.text) === ref.quote);
      if (exact !== undefined) return { index: exact.index, confidence: "high", step: 2 };
      return { index: null, confidence: "lost", step: 6 };
    },
  };
};

/**
 * The start of the code point `offset` is in, in UTF-16 code units: an offset never
 * lands between the halves of a surrogate pair. This is the only boundary rule the
 * protocol guarantees, because it's the same on every engine. Grapheme snapping
 * (whole user-perceived characters) depends on the browser's Unicode tables, so it
 * happens once, where an anchor is made (adapters), and is never redone when one
 * resolves.
 */
export const codePointStart = (text: string, offset: number): number => {
  if (offset <= 0) return 0;
  if (offset >= text.length) return text.length;
  const unit = text.charCodeAt(offset);
  const before = text.charCodeAt(offset - 1);
  const splitsPair = unit >= 0xdc00 && unit <= 0xdfff && before >= 0xd800 && before <= 0xdbff;
  return splitsPair ? offset - 1 : offset;
};
