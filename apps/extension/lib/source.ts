// Source identity (decision record after #161, finding 6): what a live word was read
// from, kept so a break can check it's still there without reading layout. Matching
// text alone never authorizes a break: the exact nodes must still be in the page and
// still the containers of the word's ranges, no range collapsed, the text unchanged
// code unit for code unit, and the geometry generation the one it was measured in.
import type { Interval, Ledger } from "./ledger";

export type SourceRecord = {
  ranges: readonly Range[];
  /** Each range's start and end node when it was read. */
  starts: readonly Node[];
  ends: readonly Node[];
  text: string;
  /** The geometry generation it was measured in. */
  generation: number;
};

export const recordSource = (ranges: readonly Range[], generation: number): SourceRecord => ({
  ranges: [...ranges],
  starts: ranges.map((r) => r.startContainer),
  ends: ranges.map((r) => r.endContainer),
  text: ranges.map((r) => r.toString()).join(""),
  generation,
});

/** Whether the word is still exactly what was read (DOM only: no layout read, no normalization). */
export const sourceIntact = (s: SourceRecord, generation: number): boolean => {
  if (s.generation !== generation) return false;
  for (let i = 0; i < s.ranges.length; i++) {
    const r = s.ranges[i]!;
    const start = s.starts[i]!;
    const end = s.ends[i]!;
    if (r.collapsed || !start.isConnected || !end.isConnected || r.startContainer !== start || r.endContainer !== end) return false;
  }
  return s.ranges.map((r) => r.toString()).join("") === s.text;
};

/**
 * The atoms the engine may break off this step (finding 1): live words whose source
 * checks pass and whose interval no other owner holds, while our sheet is there to hide
 * them. `failed`: words whose own checks failed (the zone is read again).
 */
export const admissibleOf = (
  live: Iterable<{ key: string; interval: Interval; source: SourceRecord }>,
  o: { ledger: Pick<Ledger, "ownerOf">; sheet: boolean; generation: number },
): { admissible: Set<string>; failed: string[] } => {
  const admissible = new Set<string>();
  const failed: string[] = [];
  if (!o.sheet) return { admissible, failed };
  for (const w of live) {
    if (!sourceIntact(w.source, o.generation)) failed.push(w.key);
    else if (o.ledger.ownerOf(w.interval) === null) admissible.add(w.key);
  }
  return { admissible, failed };
};
