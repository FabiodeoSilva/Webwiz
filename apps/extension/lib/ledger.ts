// The source ledger (docs/plans/physics.md, L1): one owner per piece of the page. A
// claim is a set of normalized source intervals (a block, by fingerprint and copy, and
// a range of its characters, UTF-16 code units) held by one owner: a grab (its object
// id) or a live word that broke off (its body). Claims are made synchronously, in the
// same step as what made them, and an overlapping claim is refused, so an E-grab and a
// kick on the same word in the same step leave one owner and one copy.
//
// Live attached words are the page's, not claims; they stop being live once a claim
// covers them (claimGrab takes them out of their compound at once).

export type Interval = { block: string; start: number; end: number };

const overlap = (a: Interval, b: Interval) => a.block === b.block && a.start < b.end && b.start < a.end;

export const createLedger = () => {
  const claims = new Map<string, Interval[]>();
  /** The owner of a claim overlapping `x`, or null. */
  const ownerOf = (x: Interval): string | null => {
    for (const [owner, list] of claims) if (list.some((y) => overlap(x, y))) return owner;
    return null;
  };
  return {
    ownerOf,
    /** Claims every interval for `owner`, all or none: refused when any overlaps another owner's claim. */
    claim(owner: string, intervals: readonly Interval[], commit?: () => boolean): boolean {
      for (const x of intervals) {
        const held = ownerOf(x);
        if (held !== null && held !== owner) return false;
      }
      const previous = claims.get(owner);
      claims.set(owner, [...(previous ?? []), ...intervals.map((x) => ({ ...x }))]);
      if (commit && !commit()) {
        if (previous) claims.set(owner, previous);
        else claims.delete(owner);
        return false;
      }
      return true;
    },
    /** Moves some of an owner's intervals to another (a loose compound split in two). */
    move(from: string, to: string, which: (x: Interval) => boolean): void {
      const list = claims.get(from);
      if (!list) return;
      const moving = list.filter(which);
      claims.set(from, list.filter((x) => !which(x)));
      if (moving.length > 0) claims.set(to, [...(claims.get(to) ?? []), ...moving]);
    },
    release(owner: string): void {
      claims.delete(owner);
    },
    clear(): void {
      claims.clear();
    },
    size: () => claims.size,
  };
};
export type Ledger = ReturnType<typeof createLedger>;

/**
 * A live attached word, as the ledger and the physics know it. `unchanged`: whether the
 * page still has the text it was read with (a script or an edit can change it between reads).
 */
export type LiveAtom = { key: string; interval: Interval; unchanged?: () => boolean; grabProtected?: boolean };

/**
 * An E-grab's claim (L1): refused when the source is already claimed; else claimed now,
 * and every live word it overlaps leaves its compound in the same call, so nothing in
 * this step can strike it loose as a second copy.
 */
export const claimGrab = (
  ledger: Ledger,
  live: Map<string, LiveAtom>,
  physics: { takeAtoms(keys: readonly string[]): boolean } | null,
  owner: string,
  interval: Interval,
): boolean => {
  const affected = [...live.values()].filter((a) => overlap(a.interval, interval));
  if (affected.some((a) => a.grabProtected)) return false;
  if (!ledger.claim(owner, [interval], () => !affected.length || physics?.takeAtoms(affected.map((a) => a.key)) === true)) return false;
  for (const atom of affected) live.delete(atom.key);
  return true;
};

/**
 * Words that broke off the page (a "loose" event, L1, L2): claimed for the loose body
 * in the same step, and no longer live. Returns them, or null when another owner holds
 * any of them (never, while grabs go through claimGrab) or the page's text there changed
 * since it was read: no hole opens over text that isn't the word's.
 */
export const claimLoose = (ledger: Ledger, live: Map<string, LiveAtom>, owner: string, keys: readonly string[]): LiveAtom[] | null => {
  const atoms = keys.map((k) => live.get(k)).filter((a): a is LiveAtom => a !== undefined);
  if (atoms.length !== keys.length || atoms.some((a) => a.unchanged?.() === false)) return null;
  if (!ledger.claim(owner, atoms.map((a) => a.interval))) return null;
  for (const k of keys) live.delete(k);
  return atoms;
};
