import { pageHtml, revisionPairs } from "@webwiz/test-fixtures";
import { describe, expect, it } from "vitest";
import { blockRef, blockTable, codePointStart, normalize, resolveOffset, savedSource, type NormBlock, type Resolution } from "../src/index.js";
import { contentTree } from "./support/html.js";

// Spike S11's revision test (extension doc, ADR-020; ADR-001 item 4): anchors made on
// one revision of an article, resolved on the next captured one. 50 real article
// histories from tools/fixture-capture (`--revisions`), legacy engine.
//
// Ground truth comes from a diff, never from the resolver's own clues:
// - blocks: a longest common subsequence on exact text; then, in each changed run,
//   an element named the same once on each side (an infobox row, a file) is the same
//   element; a block whose exact text appears once among the unmatched new blocks has moved
//   there; then the rest of the run is paired in order by how much of the text
//   survives: common prefix + suffix ≥ half the longer text, or half the words in
//   common (a reformatted citation). A block
//   with no partner was deleted.
// - offsets: inside an edited block, an offset before the edit keeps its place, one
//   after it shifts by the change in length, and one inside the edit has no truth.
//
// Gate: no anchor resolves to a wrong block at high confidence, no deleted block
// resolves at high confidence, and no offset is wrong at high confidence (week 5,
// ruling 1: an offset relocate moved is at most medium). The right-at-high rates
// recorded in ADR-020 are regression floors, not targets (ruling 6): they must not
// fall below them.

const ANCHORS_PER_PAGE = 200;
/** Anchors on each block the edit touched: changed, moved, renumbered or deleted. */
const ANCHORS_PER_TOUCHED_BLOCK = 3;
/**
 * Right at high confidence, measured on the 50 histories (2026-12-08) and recorded in
 * ADR-020: 9,980 of 9,997 anchors anywhere, 429 of 582 on touched blocks. Regression
 * floors, not targets (week 5, ruling 6).
 */
const RIGHT_AT_HIGH_FLOOR = { anywhere: 0.998, touched: 0.737 };
/** A changed block keeps at least this share of its text at its ends, or of its words, to count as the same block. */
const SAME_BLOCK = 0.5;

type Block = NormBlock<string>;
const blocksOf = (html: string): Block[] => normalize(contentTree(html));

/** mulberry32: a small seeded generator; the seed is the page's name. */
const seeded = (seedText: string) => {
  let a = [...seedText].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 0x9e3779b1) >>> 0, 0x811c9dc5);
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};

const commonPrefix = (a: string, b: string) => {
  let i = 0;
  while (i < a.length && i < b.length && a[i] === b[i]) i++;
  return i;
};
const commonSuffix = (a: string, b: string, prefix: number) => {
  let i = 0;
  while (i < a.length - prefix && i < b.length - prefix && a[a.length - 1 - i] === b[b.length - 1 - i]) i++;
  return i;
};
const survives = (a: string, b: string) => {
  const p = commonPrefix(a, b);
  return (p + commonSuffix(a, b, p)) / Math.max(a.length, b.length, 1);
};
/** Dice coefficient on the two texts' sets of words: 1 for the same words, in any order. */
const sharedWords = (a: string, b: string) => {
  const words = (t: string) => new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean));
  const x = words(a);
  const y = words(b);
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return x.size + y.size === 0 ? 0 : (2 * both) / (x.size + y.size);
};
const sameBlock = (a: string, b: string) => survives(a, b) >= SAME_BLOCK || sharedWords(a, b) >= SAME_BLOCK;

/** For each old block, its block in the new revision, or null (deleted). */
const truthBlocks = (old: readonly Block[], neu: readonly Block[]): (number | null)[] => {
  const n = old.length;
  const m = neu.length;
  // LCS on exact text; directions kept in a byte table for the walk back.
  const ids = new Map<string, number>();
  const id = (t: string) => ids.get(t) ?? (ids.set(t, ids.size), ids.size - 1);
  const a = old.map((b) => id(b.text));
  const b = neu.map((x) => id(x.text));
  const dir = new Uint8Array((n + 1) * (m + 1));
  let prev = new Int32Array(m + 1);
  for (let i = 1; i <= n; i++) {
    const cur = new Int32Array(m + 1);
    for (let j = 1; j <= m; j++) {
      if (a[i - 1] === b[j - 1]) {
        cur[j] = prev[j - 1]! + 1;
        dir[i * (m + 1) + j] = 1;
      } else if (prev[j]! >= cur[j - 1]!) {
        cur[j] = prev[j]!;
        dir[i * (m + 1) + j] = 2;
      } else {
        cur[j] = cur[j - 1]!;
        dir[i * (m + 1) + j] = 3;
      }
    }
    prev = cur;
  }
  const match: (number | null)[] = Array.from({ length: n }, () => null);
  for (let i = n, j = m; i > 0 && j > 0; ) {
    const d = dir[i * (m + 1) + j];
    if (d === 1) match[--i] = --j;
    else if (d === 2) i--;
    else j--;
  }
  const taken = new Set(match.filter((x): x is number => x !== null));
  // Named elements (an infobox row, a file): the same name, once on each side, is the same element.
  const uniqueKeys = (list: readonly Block[]) => {
    const seen = new Map<string, number | null>();
    list.forEach((x, i) => x.key !== undefined && seen.set(x.key, seen.has(x.key) ? null : i));
    return seen;
  };
  const newKeys = uniqueKeys(neu);
  for (const [key, i] of uniqueKeys(old)) {
    const j = newKeys.get(key);
    if (i !== null && match[i] === null && typeof j === "number" && !taken.has(j)) {
      match[i] = j;
      taken.add(j);
    }
  }
  // Moves: exact text, once among the unmatched new blocks.
  const unmatchedNew = new Map<string, number[]>();
  neu.forEach((x, j) => taken.has(j) || unmatchedNew.set(x.text, [...(unmatchedNew.get(x.text) ?? []), j]));
  old.forEach((x, i) => {
    const at = unmatchedNew.get(x.text);
    if (match[i] === null && at?.length === 1 && x.text.length > 0) {
      match[i] = at[0]!;
      taken.add(at[0]!);
      unmatchedNew.delete(x.text);
    }
  });
  // Edits: in each run between matched blocks, pair in order by surviving text.
  let lastNew = -1;
  for (let i = 0; i < n; i++) {
    if (match[i] !== null) {
      lastNew = Math.max(lastNew, match[i]!);
      continue;
    }
    const nextMatched = match.slice(i + 1).find((x): x is number => x !== null && x > lastNew) ?? m;
    for (let j = lastNew + 1; j < nextMatched; j++) {
      if (!taken.has(j) && neu[j]!.kind === old[i]!.kind && sameBlock(old[i]!.text, neu[j]!.text)) {
        match[i] = j;
        taken.add(j);
        lastNew = j;
        break;
      }
    }
  }
  return match;
};

/** Where an offset in `before` is in `after`, or null inside the edit. */
const truthOffset = (before: string, after: string, offset: number): number | null => {
  if (before === after) return offset;
  const p = commonPrefix(before, after);
  const s = commonSuffix(before, after, p);
  if (offset <= p) return offset;
  if (offset >= before.length - s) return offset + after.length - before.length;
  return null;
};

type Outcome = "right" | "wrong" | "heading" | "lost";
type Tally = Record<"high" | "medium" | "low" | "lost", Record<Outcome, number>> & { deleted: Record<Resolution["confidence"], number>; offsets: { right: number; wrong: number; noTruth: number }; offsetsAt: Record<"high" | "medium" | "low", { right: number; wrong: number }> };
const emptyTally = (): Tally => {
  const row = () => ({ right: 0, wrong: 0, heading: 0, lost: 0 });
  return { high: row(), medium: row(), low: row(), lost: row(), deleted: { high: 0, medium: 0, low: 0, lost: 0 }, offsets: { right: 0, wrong: 0, noTruth: 0 }, offsetsAt: { high: { right: 0, wrong: 0 }, medium: { right: 0, wrong: 0 }, low: { right: 0, wrong: 0 } } };
};

type Seeded = { block: Block; offset: number };

/** Two samples: anchors anywhere (what players make), and anchors on every block the edit touched (the ladder's work). */
const anchorsOf = (old: readonly Block[], neu: readonly Block[], truth: readonly (number | null)[], seedText: string) => {
  const random = seeded(seedText);
  const at = (block: Block): Seeded => ({ block, offset: codePointStart(block.text, Math.floor(random() * (block.text.length + 1))) });
  const candidates = old.filter((b) => b.text.length > 0);
  const anywhere = Array.from({ length: ANCHORS_PER_PAGE }, () => at(candidates[Math.floor(random() * candidates.length)]!));
  const touched = candidates
    .filter((b) => {
      const t = truth[b.index];
      return t === null || t === undefined || neu[t]!.text !== b.text || neu[t]!.sectionPath.join(" > ") !== b.sectionPath.join(" > ") || neu[t]!.ord !== b.ord;
    })
    .flatMap((b) => Array.from({ length: ANCHORS_PER_TOUCHED_BLOCK }, () => at(b)));
  return { anywhere, touched };
};

const measure = (old: readonly Block[], neu: readonly Block[], truth: readonly (number | null)[], anchors: readonly Seeded[]) => {
  const tally = emptyTally();
  const wrongAtHigh: string[] = [];
  const table = blockTable(neu);
  const oldTable = blockTable(old);
  for (const { block, offset } of anchors) {
    // Saved as an item's source is (M1 PR G): copies on the ref, the context around the spot.
    const source = savedSource({ lang: "en", pageId: 1, rev: 1 }, { kind: "text", block: blockRef(block), offset }, block, oldTable);
    const ref = source.anchor.block;
    const found = table.resolve(ref);
    const t = truth[block.index];
    if (t === null || t === undefined) {
      tally.deleted[found.confidence]++;
      if (found.confidence === "high") wrongAtHigh.push(`deleted block resolved at step ${found.step}: "${block.text.slice(0, 40)}"`);
      continue;
    }
    const outcome: Outcome = found.index === null ? "lost" : found.index === t ? "right" : found.step === 5 ? "heading" : "wrong";
    tally[found.confidence][outcome]++;
    if (found.confidence === "high" && outcome === "wrong") wrongAtHigh.push(`"${block.text.slice(0, 40)}" → "${neu[found.index!]!.text.slice(0, 40)}"`);
    if (outcome === "right") {
      const want = truthOffset(block.text, neu[t]!.text, offset);
      const at = resolveOffset(ref, offset, neu[t]!.text, found.confidence, source.context);
      const c = at.confidence as "high" | "medium" | "low";
      if (want === null) tally.offsets.noTruth++;
      else if (at.offset === codePointStart(neu[t]!.text, want)) {
        tally.offsets.right++;
        tally.offsetsAt[c].right++;
      } else {
        tally.offsets.wrong++;
        tally.offsetsAt[c].wrong++;
        if (c === "high") wrongAtHigh.push(`offset ${offset} in "${block.text.slice(0, 40)}" at high`);
      }
    }
  }
  return { tally, wrongAtHigh };
};

const add = (into: Tally, from: Tally) => {
  for (const c of ["high", "medium", "low", "lost"] as const) for (const o of ["right", "wrong", "heading", "lost"] as const) into[c][o] += from[c][o];
  for (const c of ["high", "medium", "low", "lost"] as const) into.deleted[c] += from.deleted[c];
  for (const o of ["right", "wrong", "noTruth"] as const) into.offsets[o] += from.offsets[o];
  for (const c of ["high", "medium", "low"] as const) for (const o of ["right", "wrong"] as const) into.offsetsAt[c][o] += from.offsetsAt[c][o];
};

const pairs = revisionPairs().map((p) => [p.pageName, p] as const);

const report = (label: string, total: Tally) => {
  const placed = (["high", "medium", "low", "lost"] as const).reduce((s, c) => s + total[c].right + total[c].wrong + total[c].heading + total[c].lost, 0);
  const deleted = Object.values(total.deleted).reduce((s, x) => s + x, 0);
  const pct = (x: number, of: number) => `${((100 * x) / Math.max(of, 1)).toFixed(1)}%`;
  console.log(
    [
      `S11 revisions, ${label}: ${placed} anchors on surviving blocks (right at high: ${total.high.right}), ${deleted} on deleted ones`,
      ...(["high", "medium", "low", "lost"] as const).map(
        (c) => `  ${c.padEnd(6)} right ${pct(total[c].right, placed)} · wrong ${pct(total[c].wrong, placed)} · heading ${pct(total[c].heading, placed)} · lost ${pct(total[c].lost, placed)}`,
      ),
      `  deleted blocks: high ${total.deleted.high} · medium ${total.deleted.medium} · low ${total.deleted.low} · lost ${total.deleted.lost}`,
      `  offsets on right blocks: right ${total.offsets.right} · wrong ${total.offsets.wrong} · inside an edit ${total.offsets.noTruth}`,
      `  offsets by confidence (ruling 1): ${(["high", "medium", "low"] as const).map((c) => `${c} right ${total.offsetsAt[c].right}, wrong ${total.offsetsAt[c].wrong}`).join(" · ")}`,
    ].join("\n"),
  );
  return placed;
};

/** One pair's measurements, computed once: the per-page tests and the totals share them, whichever run. */
const measured = new Map<string, { anywhere: ReturnType<typeof measure>; touched: ReturnType<typeof measure> }>();
const measurePair = (name: string, pair: (typeof pairs)[number][1]) => {
  let out = measured.get(name);
  if (!out) {
    const old = blocksOf(pageHtml(pair.old));
    const neu = blocksOf(pageHtml(pair.new));
    const truth = truthBlocks(old, neu);
    const anchors = anchorsOf(old, neu, truth, name);
    out = { anywhere: measure(old, neu, truth, anchors.anywhere), touched: measure(old, neu, truth, anchors.touched) };
    measured.set(name, out);
  }
  return out;
};

describe("anchors across revisions, on captured article histories (S11)", () => {
  it("has 50 revision pairs", () => {
    expect(pairs).toHaveLength(50);
  });

  it.each(pairs)("%s: nothing wrong at high confidence", (name, pair) => {
    const { anywhere: a, touched: t } = measurePair(name, pair);
    expect([...a.wrongAtHigh, ...t.wrongAtHigh]).toEqual([]);
  });

  it("stays above the right-at-high floors, with no offset wrong at high, and reports the rates by confidence", () => {
    const anywhere = emptyTally();
    const touched = emptyTally();
    for (const [name, pair] of pairs) {
      const m = measurePair(name, pair);
      add(anywhere, m.anywhere.tally);
      add(touched, m.touched.tally);
    }
    const placed = report(`anchors anywhere (${pairs.length} pairs × ${ANCHORS_PER_PAGE})`, anywhere);
    const placedTouched = report(`anchors on touched blocks (${ANCHORS_PER_TOUCHED_BLOCK} each)`, touched);
    for (const t of [anywhere, touched]) {
      expect(t.deleted.high).toBe(0);
      expect(t.high.wrong).toBe(0);
      expect(t.offsetsAt.high.wrong).toBe(0);
    }
    expect(anywhere.high.right / placed).toBeGreaterThanOrEqual(RIGHT_AT_HIGH_FLOOR.anywhere);
    expect(touched.high.right / placedTouched).toBeGreaterThanOrEqual(RIGHT_AT_HIGH_FLOOR.touched);
  }, 60_000); // run alone, it measures all 50 pairs itself
});
