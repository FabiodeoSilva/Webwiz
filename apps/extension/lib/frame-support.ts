// Author support topology from verified visual surfaces. The engine receives
// only keys, roots, bonds and compound IDs, not HTML tags or side names.
import type { SupportNetwork } from "@webwiz/sim";
import { FRAME_SIDES } from "./frame-mask";
import type { PaintSourceRecord } from "./source";
import { notePreview } from "./preview";

export type FrameCohort = { source: PaintSourceRecord; compound: number; keys: readonly string[] };

export const frameSupportNetwork = (cohorts: readonly FrameCohort[], detached: readonly PaintSourceRecord[]): SupportNetwork | null => {
  notePreview("ww-preview-structures");
  const first = cohorts[0]?.source;
  if (!first?.frame) return null;
  const expected = FRAME_SIDES.filter((_, i) => first.frame![i]! > 0);
  const entries = [
    ...cohorts.map((c) => ({ source: c.source, compound: c.compound as number | null })),
    ...detached.map((source) => ({ source, compound: null })),
  ];
  const bySide = new Map(entries.map((e) => [e.source.layer, e]));
  // Unknown is not detached: every drawn side must have a verified sensor or
  // an actual owned mask, including after a zone move/rebuild.
  if (entries.length !== expected.length || bySide.size !== entries.length ||
      entries.some(({source}) => source.el !== first.el || source.sourceId !== first.sourceId || source.color !== first.color ||
        !source.frame || !source.frame.every((w,i) => w === first.frame![i]) || !expected.some((s) => s === source.layer))) return null;
  const has = (side: typeof FRAME_SIDES[number]) => bySide.has(side);
  const vertical = has("left") || has("right");
  const nodes = expected.map((side) => ({
    key: side,
    compound: bySide.get(side)!.compound,
    // A base anchors the uprights. When there's no base the uprights are the
    // page anchors. A beam without uprights is its own independent stroke.
    rooted: side === "bottom" || (side === "top" ? !vertical : !has("bottom")),
  }));
  const bonds = expected.flatMap((side) => side === "top" || side === "bottom"
    ? (["left","right"] as const).filter(has).map((other) => ({a:side,b:other})) : []);
  return { nodes, bonds };
};
