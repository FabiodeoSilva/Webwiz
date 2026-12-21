// Publishing a break (decision record after #161, finding 1, step 3): the words a loose
// body carries leave the page all together or not at all. Masks (holes) open first, in
// order; if one is refused, those already open close again and no view is made: the
// caller welds the body back (physics.reattach) and releases its claim. By construction
// (the engine only breaks admissible atoms) this is never a normal outcome: a guard, and
// the path failure injection takes.

export const publishBody = <W, V>(
  words: readonly W[],
  o: { open(word: W): number | null; close(hole: number): void; view(word: W): V },
): { word: W; view: V; hole: number }[] | null => {
  const holes: number[] = [];
  for (const w of words) {
    const hole = o.open(w);
    if (hole === null) {
      for (const h of holes) o.close(h);
      return null;
    }
    holes.push(hole);
  }
  return words.map((word, i) => ({ word, view: o.view(word), hole: holes[i]! }));
};

/** Multi-cohort release: reserve every source mask before making any views.
 * Preserve word order so body/event partitioning stays exactly as received. */
export const publishCohorts = <W, V>(
  words: readonly W[],
  o: { key(word: W): string; valid(group: readonly W[]): boolean; open(group: readonly W[]): number | null; close(hole: number): void; view(word: W): V },
): { word: W; view: V; hole: number }[] | null => {
  const groups = new Map<string, W[]>();
  for (const word of words) {
    const key = o.key(word);
    const group = groups.get(key) ?? [];
    group.push(word);
    groups.set(key, group);
  }
  if ([...groups.values()].some((group) => !o.valid(group))) return null;
  const opened = new Map<string, number>();
  for (const [key, group] of groups) {
    const hole = o.open(group);
    if (hole === null) {
      for (const h of opened.values()) o.close(h);
      return null;
    }
    opened.set(key, hole);
  }
  return words.map((word) => ({ word, view: o.view(word), hole: opened.get(o.key(word))! }));
};
