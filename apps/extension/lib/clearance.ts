import type { PageBox } from "@webwiz/render";

/** Something that may lie in a hole: its box now, whether it's a broken word (P1) and whether it's at rest. */
export type InTheWay<K> = { key: K; box: PageBox; piece: boolean; resting: boolean };

/**
 * Whether a hole can close now (ADR-023: never around the wizard or a prop), and which
 * broken words lying in it should heal at once. A broken word is ephemeral: rather than
 * hold the hole open, it heals, and the hole closes once its body has gone. Without that,
 * two words resting in each other's holes would wait for each other forever.
 */
export const clearance = <K>(
  blocked: (boxes: readonly PageBox[]) => boolean,
  wizard: PageBox,
  others: readonly InTheWay<K>[],
): { clear: boolean; healNow: K[] } => {
  const inside = others.filter((q) => blocked([q.box]));
  return {
    clear: !blocked([wizard]) && inside.length === 0,
    healNow: inside.filter((q) => q.piece && q.resting).map((q) => q.key),
  };
};
