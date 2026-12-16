// Holes (ADR-023, decision 1, as amended by H2): the page's looks change only through
// `ww-` highlights and one stylesheet of ours, a constructed sheet the game appends to
// `document.adoptedStyleSheets` and removes at teardown. Its first rule is the marker,
// so any world of ours can find it; its rules are built here from structural
// selectors only, never from page text.

/** The first rule of our adopted sheet: how a world of ours that holds no reference finds it (H2). */
export const HOLE_SHEET_MARKER = "@layer ww-holes;";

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

/**
 * The stylesheet for a set of hidden elements: the highlight rule, and one hidden rule
 * each. Never `display: none`: the space stays. Throws on a selector of any other
 * shape than `HOLE_SELECTOR`, or on more than `MAX_HIDDEN_ELEMENTS` (the game checks
 * both before it opens a hole, so a throw is a bug, never a page).
 */
export type StripSide = "top" | "bottom" | "all";
export type StripMask = { selector: string; side: StripSide };
export const holeStylesheet = (hidden: readonly string[], strips: readonly StripMask[] = []): string => {
  if (hidden.length + strips.length > MAX_HIDDEN_ELEMENTS) throw new Error(`hole sheet: at most ${MAX_HIDDEN_ELEMENTS} hidden elements, got ${hidden.length}`);
  for (const s of [...hidden, ...strips.map(x => x.selector)]) if (s.length > 512 || !HOLE_SELECTOR.test(s)) throw new Error("hole sheet: not a structural selector from body");
  return [
    `::highlight(${HOLE_HIGHLIGHT}) { color: transparent; text-decoration: none; text-shadow: none; }`,
    ...hidden.map((s) => `${s} { visibility: hidden !important; }`),
    ...strips.map(({ selector, side }) => {
      // Only these fixed declarations, never page-controlled property names/CSS.
      if (side === "all") return `${selector} { visibility: hidden !important; }`;
      if (side === "top") return `${selector} { border-top-color: transparent !important; }`;
      if (side === "bottom") return `${selector} { border-bottom-color: transparent !important; }`;
      throw new Error("hole sheet: invalid strip side");
    }),
  ].join("\n");
};
