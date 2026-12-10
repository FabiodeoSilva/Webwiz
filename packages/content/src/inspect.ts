// Targeting and inspect (extension doc, Sections 5.4.1 and 5.11; ADR-021, decisions 3, 4
// and 10). Data only.
/** Targets in reach that Tab cycles through: at most this many, nearest first (Section 5.11). */
export const MAX_TARGETS = 10;
/** An element is in reach when its box is within this distance of the wizard's box, px. */
export const TARGET_REACH_PX = 96;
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
