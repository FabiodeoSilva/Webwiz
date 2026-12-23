// Browser bridge for the simulation's source-ownership authority (L1).
// Keep the existing host API; source validation and solver publication stay here.
import { createSourceOwnership, sourceOverlap, type MatterSourceSpan, type MatterSourceOwnership } from "@webwiz/sim";

export type Interval = MatterSourceSpan;

/**
 * One ownership path (P2 A4): the ledger's owner is the prop's object id, for a grabbed or
 * thrown prop and a loose piece alike, and matter is keyed by its source's start.
 */
export const LOCAL_OBJECT_PREFIX = "l:";
/** A loose body's prop, and so its claim's owner. */
export const pieceObj = (body: number) => `${LOCAL_OBJECT_PREFIX}w${body}`;
/** A source's key: its block and start, as a live word's (pieces) and a grabbed word's. */
export const sourceKey = (span: Interval) => `${span.block}:${span.start}`;
/** A prop's matter key: its source's, or, with no source on this page (an arrival, the rest of the page), its own. */
export const matterKey = (obj: string, span: Interval | null | undefined) => (span ? sourceKey(span) : `prop:${obj}`);
export type Ledger = MatterSourceOwnership;
export const createLedger = createSourceOwnership;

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
  const affected = [...live.values()].filter((a) => sourceOverlap(a.interval, interval));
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
  if (new Set(keys).size !== keys.length) return null;
  const atoms = keys.map((k) => live.get(k)).filter((a): a is LiveAtom => a !== undefined);
  if (atoms.length !== keys.length || atoms.some((a) => a.unchanged?.() === false)) return null;
  if (!ledger.claim(owner, atoms.map((a) => a.interval))) return null;
  for (const k of keys) live.delete(k);
  return atoms;
};
