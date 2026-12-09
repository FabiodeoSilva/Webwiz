// Resolving an anchor's block in this reading of the page: ADR-001's backup ladder,
// as built for spike S11 (extension doc, ADR-020). Pure: the caller passes the blocks
// it has read, and gets back an index into them, local to this reading (week 2
// ruling 2: block numbers never leave it).
//
// Steps 1 and 2 find the block itself (high). Steps 3 to 5 (medium, low) find where it
// went after an edit, from the clues a BlockRef carries: its section's hash, its
// position in the section and its first characters (the quote). Built for S11's
// revision test; the rates it measured are in ADR-020.
//
// Saved anchors (M1 PR G) add two clues. A saved ref records how many blocks had its
// text (`copies`): step 2 stays high only while the page still has that many, else
// it's medium and chooses by section and position. And a spot in text carries about
// 16 characters on each side (`anchorContext`), which `relocate` searches first.
import { hash53 } from "./hash.js";
import { CONTEXT_UTF16_UNITS } from "./limits.js";
import { quoteOf, type NormBlock } from "./normalize.js";
import type { BlockRef } from "./types.js";

export type Confidence = "high" | "medium" | "low" | "lost";

export type Resolution =
  | { index: number; confidence: "high"; step: 1 | 2 }
  | { index: number; confidence: "medium"; step: 2 | 3 | 4 }
  | { index: number; confidence: "low"; step: 4 | 5 }
  | { index: null; confidence: "lost"; step: 6 };

export type BlockTable = {
  readonly size: number;
  resolve(ref: BlockRef): Resolution;
  /** How many blocks of this reading have exactly this text (a saved ref's `copies`). */
  copiesOf(text: string): number;
};

type Readable = Pick<NormBlock<unknown>, "index" | "text" | "occ" | "key"> & Partial<Pick<NormBlock<unknown>, "sectionPath" | "ord" | "kind">>;

/** Step 3: how far a block's position in its section may have moved. */
export const NEAR_ORD = 3;
/** Step 3: how alike two quotes must be (1 − edit distance / length). */
export const SIMILAR_QUOTE = 0.6;
/** Step 4: a quote this short says too little to search for. */
export const MIN_QUOTE_SEARCH = 8;
/** Step 4, fuzzy: at most this share of the quote's characters may differ. */
export const FUZZY_QUOTE_EDITS = 0.2;

/** Edit distance between two short strings (quotes: at most 24 units). */
const editDistance = (a: string, b: string): number => {
  let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    prev = cur;
  }
  return prev[b.length]!;
};

/** 1 for equal quotes, 0 for nothing in common. */
export const quoteSimilarity = (a: string, b: string): number => {
  const n = Math.max(a.length, b.length);
  return n === 0 ? 1 : 1 - editDistance(a, b) / n;
};

/**
 * The fewest edits that turn `pattern` into some substring of `text`, and where that
 * substring starts (Sellers' approximate matching; O(pattern × text)).
 */
export const fuzzyFind = (pattern: string, text: string): { edits: number; at: number } => {
  const m = pattern.length;
  // Two columns of each, swapped per text unit: no allocation inside the loop (a
  // full-page search runs over every block's text).
  let col = Int32Array.from({ length: m + 1 }, (_, i) => i);
  let start = new Int32Array(m + 1);
  let next = new Int32Array(m + 1);
  let nextStart = new Int32Array(m + 1);
  let best = { edits: m, at: 0 };
  for (let j = 1; j <= text.length; j++) {
    next[0] = 0;
    nextStart[0] = j;
    for (let i = 1; i <= m; i++) {
      const sub = col[i - 1]! + (pattern[i - 1] === text[j - 1] ? 0 : 1);
      const del = col[i]! + 1;
      const ins = next[i - 1]! + 1;
      if (sub <= del && sub <= ins) {
        next[i] = sub;
        nextStart[i] = start[i - 1]!;
      } else if (ins <= del) {
        next[i] = ins;
        nextStart[i] = nextStart[i - 1]!;
      } else {
        next[i] = del;
        nextStart[i] = start[i]!;
      }
    }
    if (next[m]! < best.edits) best = { edits: next[m]!, at: nextStart[m]! };
    [col, next] = [next, col];
    [start, nextStart] = [nextStart, start];
  }
  return best;
};

/**
 * Indexes one reading's blocks for resolving: by stable name (only names no other
 * block shares), by text hash plus copy number (confirmed by the quote), and by
 * section, for the steps after an edit. Built on demand, when something needs a
 * durable anchor (a save, later a message), never per frame.
 */
export const blockTable = (blocks: readonly Readable[]): BlockTable => {
  const byKey = new Map<string, number | null>(); // null: shared by two blocks, so not a stable name
  const byText = new Map<string, Readable[]>(); // a bucket: two texts can share a hash
  const byFp = new Map<number, Readable[]>(); // every copy of a text, under its hash
  const bySection = new Map<number, Readable[]>();
  const headingOf = new Map<number, Readable>();
  const addTo = <K>(map: Map<K, Readable[]>, k: K, b: Readable) => {
    const list = map.get(k);
    if (list) list.push(b);
    else map.set(k, [b]);
  };
  for (const b of blocks) {
    if (b.key !== undefined) byKey.set(b.key, byKey.has(b.key) ? null : b.index);
    const fp = hash53(b.text);
    addTo(byText, `${fp}:${b.occ}`, b);
    addTo(byFp, fp, b);
    const sec = hash53((b.sectionPath ?? []).join(" > "));
    addTo(bySection, sec, b);
    if (b.kind === "heading" && !headingOf.has(sec)) headingOf.set(sec, b);
  }
  const ordOf = (b: Readable) => b.ord ?? b.index;
  /** Blocks whose text holds the quote, the one nearest the old position first. */
  const holding = (list: readonly Readable[], ref: BlockRef) =>
    list.filter((b) => b.text.includes(ref.quote)).sort((x, y) => Math.abs(ordOf(x) - ref.ord) - Math.abs(ordOf(y) - ref.ord));
  return {
    size: blocks.length,
    copiesOf: (text) => (byFp.get(hash53(text)) ?? []).filter((b) => b.text === text).length,
    resolve: (ref) => {
      const named = ref.key === undefined ? undefined : byKey.get(ref.key);
      if (typeof named === "number") return { index: named, confidence: "high", step: 1 };
      // The hash alone isn't proof: the quote must match too.
      const exact = byText.get(`${ref.fp}:${ref.occ}`)?.find((b) => quoteOf(b.text) === ref.quote);
      if (ref.copies === undefined) {
        // Made in this reading: copy numbers can't have shifted.
        if (exact !== undefined) return { index: exact.index, confidence: "high", step: 2 };
      } else {
        // Saved: the copy number holds only while the page has as many copies as then.
        const same = (byFp.get(ref.fp) ?? []).filter((b) => quoteOf(b.text) === ref.quote);
        if (exact !== undefined && same.length === ref.copies) return { index: exact.index, confidence: "high", step: 2 };
        const sec = (b: Readable) => (hash53((b.sectionPath ?? []).join(" > ")) === ref.sec ? 0 : 1);
        const best = same.sort((x, y) => sec(x) - sec(y) || Math.abs(ordOf(x) - ref.ord) - Math.abs(ordOf(y) - ref.ord))[0];
        if (best !== undefined) return { index: best.index, confidence: "medium", step: 2 };
      }
      const section = bySection.get(ref.sec) ?? [];
      // Step 3: the same section and about the same place, starting much the same.
      // A block without text (a figure) has an empty quote, which every text holds:
      // it has no text to compare, so it skips to step 5.
      const near = section
        .filter((b) => ref.quote.length > 0 && Math.abs(ordOf(b) - ref.ord) <= NEAR_ORD && b.text.length > 0)
        .map((b) => ({ b, score: b.text.includes(ref.quote) ? 1 : quoteSimilarity(ref.quote, quoteOf(b.text)) }))
        .filter((c) => c.score >= SIMILAR_QUOTE)
        .sort((x, y) => y.score - x.score || Math.abs(ordOf(x.b) - ref.ord) - Math.abs(ordOf(y.b) - ref.ord))[0];
      if (near) return { index: near.b.index, confidence: "medium", step: 3 };
      // Step 4: the quote, in the section (medium), then anywhere on the page (low).
      if (ref.quote.length >= MIN_QUOTE_SEARCH) {
        const inSection = holding(section, ref)[0];
        if (inSection) return { index: inSection.index, confidence: "medium", step: 4 };
        const onPage = holding(blocks, ref);
        if (onPage.length === 1) return { index: onPage[0]!.index, confidence: "low", step: 4 };
        // Approximately: the fewest edits, in the section first; a tie on the page is no answer.
        const limit = Math.floor(ref.quote.length * FUZZY_QUOTE_EDITS);
        const fuzzy = (list: readonly Readable[]) => {
          const found = list.map((b) => ({ b, edits: fuzzyFind(ref.quote, b.text).edits })).filter((c) => c.edits <= limit).sort((x, y) => x.edits - y.edits);
          return found.length > 0 && (found.length === 1 || found[0]!.edits < found[1]!.edits) ? found[0]!.b : undefined;
        };
        const close = fuzzy(section) ?? fuzzy(blocks);
        if (close) return { index: close.index, confidence: "low", step: 4 };
      }
      // Step 5: the section's heading.
      const heading = headingOf.get(ref.sec);
      if (heading) return { index: heading.index, confidence: "low", step: 5 };
      return { index: null, confidence: "lost", step: 6 };
    },
  };
};

/** Where a quote starts in a text: exactly, else within step 4's fuzzy limit; -1 when neither (or too short to search). */
const quoteStart = (quote: string, text: string): number => {
  if (quote.length < MIN_QUOTE_SEARCH) return -1;
  const exact = text.indexOf(quote);
  if (exact >= 0) return exact;
  const close = fuzzyFind(quote, text);
  return close.edits <= Math.floor(quote.length * FUZZY_QUOTE_EDITS) ? close.at : -1;
};

/** The characters around a spot in text: the context a saved anchor carries (M1 PR G). */
export type AnchorContext = { before: string; after: string };

/**
 * Up to 16 code units on each side of `offset`, each end moved inward rather than
 * split a surrogate pair (so a side can be one unit short).
 */
export const anchorContext = (text: string, offset: number): AnchorContext => {
  const at = codePointStart(text, offset);
  let start = Math.max(0, at - CONTEXT_UTF16_UNITS);
  if (codePointStart(text, start) !== start) start++;
  const end = codePointStart(text, Math.min(text.length, at + CONTEXT_UTF16_UNITS));
  return { before: text.slice(start, at), after: text.slice(at, end) };
};

/**
 * Where the context puts the spot in `text`: its offset when the context occurs
 * exactly once, "ambiguous" when more often, null when nowhere or too short to say.
 */
const spotByContext = (context: AnchorContext, text: string): number | "ambiguous" | null => {
  const needle = context.before + context.after;
  if (needle.length < MIN_QUOTE_SEARCH) return null;
  const at = text.indexOf(needle);
  if (at < 0) return null;
  return text.indexOf(needle, at + 1) >= 0 ? "ambiguous" : at + context.before.length;
};

const unchanged = (ref: BlockRef, text: string) => hash53(text) === ref.fp && quoteOf(text) === ref.quote;

/**
 * An anchor's offset in the block it resolved to. Unchanged text keeps it. Changed
 * text: where the context is found, once (a saved anchor); else moved by where the
 * quote now starts (an insertion before it), found exactly or as step 4 finds it
 * approximately; else kept within the text. Snapped to a code point, never to a
 * grapheme (that is the adapter's, at creation).
 */
export const relocate = (ref: BlockRef, offset: number, text: string, context?: AnchorContext): number => {
  if (unchanged(ref, text)) return codePointStart(text, offset);
  const spot = context === undefined ? null : spotByContext(context, text);
  if (typeof spot === "number") return codePointStart(text, spot);
  const at = quoteStart(ref.quote, text);
  return codePointStart(text, Math.min(text.length, Math.max(0, (at >= 0 ? at : 0) + offset)));
};

/** Where an anchor's offset lands in the block it resolved to, and how sure that is. */
export type OffsetResolution = { offset: number; confidence: Confidence; relocated: boolean };

/**
 * `relocate`, with the offset's confidence (week 5, ruling 1). Unchanged text keeps
 * the block's confidence. When the text changed, an offset the context placed
 * (found exactly once) keeps it too (M1 PR G); one moved by the quote is at most
 * medium, since an edit inside the block before the spot is invisible to the quote.
 */
export const resolveOffset = (ref: BlockRef, offset: number, text: string, block: Confidence, context?: AnchorContext): OffsetResolution => {
  const relocated = !unchanged(ref, text);
  const placed = relocated && context !== undefined && typeof spotByContext(context, text) === "number";
  return { offset: relocate(ref, offset, text, context), confidence: relocated && !placed && block === "high" ? "medium" : block, relocated };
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
