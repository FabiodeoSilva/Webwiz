// Targeting and inspect (extension doc, Sections 5.4.1 and 5.11; ADR-021, decisions 3, 4
// and 10). Data only.
/** Targets in reach that Tab cycles through: at most this many, nearest first (Section 5.11). */
export const MAX_TARGETS = 10;
/** An element is in reach when its box is within this distance of the wizard's box, px. */
export const TARGET_REACH_PX = 96;
/**
 * Images rank as if this much nearer than they are, and ahead of text at a tie
 * (ADR-024, decision 6): standing on one or beside it, E takes the image, not a
 * word next to it. As far as the reach, because a floated figure's margins put the
 * text beside it 58 to 84 px away on the fixtures. Tab still cycles to everything
 * else in reach, and the reach ring's clicks take characters and words.
 */
export const IMAGE_PREFERENCE_PX = TARGET_REACH_PX;
/**
 * The reach ring (ADR-024, decision 1): a circle around the wizard's centre that takes
 * the mouse; its radius is the grab reach, from the wizard's centre, px.
 */
export const REACH_RING_PX = 118;
/** E throws toward the pointer when the mouse moved this recently, else forward, ms. */
export const AIM_RECENT_MS = 2000;

/**
 * Kinds that can be hinted, selected and inspected. Layout containers, inline
 * formatting, table parts, list items and undrawn markup can't: a hint on them would
 * outline the paragraph or table they belong to again.
 */
export const TARGET_KINDS: readonly string[] = [
  "paragraph", "heading", "image", "link", "list", "table", "infobox", "code", "quote", "figure",
  "caption", "control", "media", "math", "navigation", "notice", "note", "citation", "rule", "image-map", "unknown",
];

/** The computed CSS properties the inspect card lists, read-only. */
export const INSPECT_CSS_PROPERTIES: readonly string[] = ["display", "font-family", "font-size", "color"];

/**
 * Locale message keys for an inspect line: `inspect_<inspectKey>` once the writers
 * room's texts arrive; until then, and for any key without its own text, one line per
 * material: `inspectFallback_<material>`.
 */
export const INSPECT_MESSAGE_PREFIX = "inspect_";
export const INSPECT_FALLBACK_PREFIX = "inspectFallback_";

// The grab cue's scoring (cue step 1, architect 2026-12-29): what the cue marks among the words in
// reach. A candidate's cost is its distance, px, from his hands as they'll be CUE_LOOKAHEAD_S ahead,
// plus a penalty behind his facing, less a bonus at hand height and for headings, links and images,
// plus a penalty for short function words. Never under CUE_COST_FLOOR_PX, so "better by a share" means something.
export const CUE_LOOKAHEAD_S = 0.1;
export const CUE_BEHIND_PX = 24;
export const CUE_HAND_HEIGHT_PX = 10;
export const CUE_KIND_PX = 8;
export const CUE_KINDS: readonly string[] = ["heading", "link", "image"];
export const CUE_FUNCTION_PX = 12;
export const CUE_COST_FLOOR_PX = 8;
/** Stickiness: the cue keeps its target until a rival costs this share of it or less, once held CUE_HOLD_MS. */
export const CUE_SWITCH_RATIO = 0.75;
export const CUE_HOLD_MS = 200;
/** Short function words (English, lower case): rarely what a player reaches for. */
export const CUE_FUNCTION_WORDS: readonly string[] = [
  "a", "an", "the", "of", "to", "in", "on", "at", "by", "for", "and", "or", "but", "nor", "as", "is", "it", "its",
  "be", "was", "are", "were", "if", "so", "than", "that", "this", "with", "from", "into", "onto", "up", "out", "off", "no", "not",
];
