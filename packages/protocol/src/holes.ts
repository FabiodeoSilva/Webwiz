// Holes (ADR-023, decision 1): the page's looks change only through `ww-` highlights
// and one stylesheet of ours, which the service worker inserts with
// scripting.insertCSS and removes with removeCSS. The game sends which elements to
// hide, as structural selectors; the worker builds the stylesheet itself, so no CSS
// text ever crosses the message boundary.

/** The highlight a grabbed character, word, heading or link joins: its glyphs go transparent. */
export const HOLE_HIGHLIGHT = "ww-hole";

/** The most elements hidden at once (each grabbed image or box; props are capped lower). */
export const MAX_HIDDEN_ELEMENTS = 64;

/**
 * A hidden element's selector: child positions from `body` (ADR-024, decision 6: the
 * whole page), which matches exactly one element by construction (checked in the
 * page before it's sent). Our layers hang from `<html>`, never under `body`.
 */
export const HOLE_SELECTOR = /^body(?: > \*:nth-child\([1-9]\d{0,3}\)){1,64}$/;

/** The stylesheet for a set of hidden elements: the highlight rule, and one hidden rule each. Never `display: none`: the space stays. */
export const holeStylesheet = (hidden: readonly string[]): string =>
  [
    `::highlight(${HOLE_HIGHLIGHT}) { color: transparent; text-decoration: none; text-shadow: none; }`,
    ...hidden.map((s) => `${s} { visibility: hidden !important; }`),
  ].join("\n");
