// DOM-only so the exact range checks run in a browser without the adapter bundle.
export type TextSourceRecord = {
  ranges: readonly Range[];
  /** Each range's start and end node when it was read. */
  starts: readonly Node[];
  ends: readonly Node[];
  text: string;
  /** The geometry generation it was measured in. */
  generation: number;
};

export const recordSource = (ranges: readonly Range[], generation: number): TextSourceRecord => ({
  ranges: [...ranges],
  starts: ranges.map((r) => r.startContainer),
  ends: ranges.map((r) => r.endContainer),
  text: ranges.map((r) => r.toString()).join(""),
  generation,
});

export const textSourceIntact = (s: TextSourceRecord, generation: number): boolean => {
  if (s.generation !== generation) return false;
  for (let i = 0; i < s.ranges.length; i++) {
    const r = s.ranges[i]!;
    const start = s.starts[i]!;
    const end = s.ends[i]!;
    if (r.collapsed || !start.isConnected || !end.isConnected || r.startContainer !== start || r.endContainer !== end) return false;
  }
  return s.ranges.map((r) => r.toString()).join("") === s.text;
};
