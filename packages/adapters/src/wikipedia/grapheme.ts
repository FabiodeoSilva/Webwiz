// Grapheme boundaries, for making anchors (ADR-020): an anchor lands on a whole
// user-perceived character (a letter with its combining marks, an emoji sequence),
// never inside one. Intl.Segmenter follows the browser's Unicode tables, which change
// between versions, so this runs only where an anchor is made, on this device. The
// offset it gives is then stored as is: resolving never snaps again, and the
// protocol's only boundary rule is the code point (codePointStart).
const segmenter = new Intl.Segmenter("und", { granularity: "grapheme" });

/** Where each grapheme starts, in UTF-16 code units. */
export const graphemeStarts = (text: string): number[] => Array.from(segmenter.segment(text), (s) => s.index);

/** The grapheme `offset` is in, as [start, end) in UTF-16 code units; at or past the end, an empty one there. */
export const graphemeAt = (text: string, offset: number): { start: number; end: number } => {
  if (offset >= text.length) return { start: text.length, end: text.length };
  const s = segmenter.segment(text).containing(Math.max(0, offset));
  return s ? { start: s.index, end: s.index + s.segment.length } : { start: offset, end: offset + 1 };
};

/** The start of the grapheme `offset` is in; the end of the text stays the end. */
export const snapToGrapheme = (text: string, offset: number): number => graphemeAt(text, offset).start;
