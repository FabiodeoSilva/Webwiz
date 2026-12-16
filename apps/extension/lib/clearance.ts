import type { PageBox } from "@webwiz/render";

/** A prop that can occupy a source hole. Sleeping rubble is still material. */
export type InTheWay<K> = { key: K; box: PageBox; piece: boolean; resting: boolean };

/** Restoration must wait for an empty source. Never delete another piece to make room. */
export const clearance = <K>(
  blocked: (boxes: readonly PageBox[]) => boolean,
  wizard: PageBox,
  others: readonly InTheWay<K>[],
): { clear: boolean } => ({ clear: !blocked([wizard]) && !others.some(q => blocked([q.box])) });
