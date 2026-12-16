// The ground anchor (extension doc, Section 5.7): which characters the wizard
// stands on, so it can be re-placed on the same word after a rescan.
import type { Level, Platform, PlatformInput } from "./level.js";
import { detach, refindContact, type World } from "./world.js";

export type GroundAnchor = { blockId: number; charOffset: number };

/** The character under the wizard's centre, interpolated along the platform. */
export const anchorOn = (p: Platform, centreX: number): GroundAnchor => {
  const span = p.x1 - p.x0;
  const t = span > 0 ? Math.min(1, Math.max(0, (centreX - p.x0) / span)) : 0;
  return { blockId: p.blockId, charOffset: p.charStart + Math.round(t * (p.charEnd - p.charStart)) };
};

/** Where a character sits along a platform. Multiplies first, so whole numbers stay exact. */
export const xOf = (p: PlatformInput, charOffset: number): number =>
  p.charEnd > p.charStart ? p.x0 + ((charOffset - p.charStart) * (p.x1 - p.x0)) / (p.charEnd - p.charStart) : p.x0;

/**
 * Swaps in a rescanned level. A wizard standing on a platform is re-placed on the
 * platform now holding the same character; if that block is gone it keeps its
 * position and falls, with every contact and lock cleared (ADR-025, decision 4). A wall
 * or a ledge (or the ground, but a prop) is kept only if the new level has one where he is.
 */
export const reanchor = (world: World, level: Level): void => {
  world.level = level;
  const w = world.wizard;
  if (!w.anchor) {
    refindContact(world);
    return;
  }
  const { blockId, charOffset } = w.anchor;
  const lines = level.platforms.filter((p) => p.blockId === blockId && p.charStart <= charOffset && charOffset <= p.charEnd);
  // A character at a line break is the start of the next line.
  const target = lines.find((p) => charOffset < p.charEnd) ?? lines[lines.length - 1];
  if (!target) {
    detach(w);
    return;
  }
  w.x = Math.min(Math.max(0, xOf(target, charOffset) - w.w / 2), level.width - w.w);
  w.y = target.y - w.h;
  w.vy = 0;
  w.contact = { kind: "ground", surface: { kind: "platform", id: target.id } };
};
