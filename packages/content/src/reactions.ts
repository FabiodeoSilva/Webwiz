// Hit reactions (ADR-021, decisions 1, 2 and 10; plan E). Data only.
import type { Material } from "./classifier.js";

/** Effects playing at once in the document layer; past this, the oldest ends early. */
export const MAX_REACTIONS = 8;
/** Hits whose element is found and classified per frame; the rest wait a frame. */
export const MAX_HIT_CLASSIFICATIONS = 4;
/** Hits waiting for a frame; past this, the oldest are dropped. */
export const MAX_PENDING_HITS = 16;

export type ReactionEffectName = "paper" | "rope" | "stone" | "glass" | "crate";

/** The effect each material plays. Materials that arrive after M3 play as crates until then. */
export const REACTION_EFFECT: Readonly<Record<Material, ReactionEffectName>> = {
  paper: "paper",
  stone: "stone",
  glass: "glass",
  rope: "rope",
  crate: "crate",
  wood: "crate",
  rune: "crate",
  echo: "crate",
  switch: "crate",
};
