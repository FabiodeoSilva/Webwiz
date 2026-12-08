// Grapheme boundaries, for making anchors (ADR-020): an anchor lands on a whole
// user-perceived character (a letter with its combining marks, an emoji sequence),
// never inside one. Intl.Segmenter follows the browser's Unicode tables, which change
// between versions, so this runs only where an anchor is made, on this device. The
// offset it gives is then stored as is: resolving never snaps again, and the
// protocol's only boundary rule is the code point (codePointStart).
const segmenter = new Intl.Segmenter("und", { granularity: "grapheme" });

// The browser's caret never crosses a text node: a grapheme ends where a text node
// does, even where Unicode would join across (a skin-tone modifier at the start of
// its own <span>, after a space in the element before). Block text joins text nodes,
// so callers pass `breaks`: the offsets where a text node starts (anchors.ts,
// textBreaks). Found by S11's layout matrix; pinned by grapheme-caret.spec.ts.

/** Where each grapheme starts, in UTF-16 code units; `breaks` (sorted) always start one. */
export const graphemeStarts = (text: string, breaks: readonly number[] = []): number[] => {
  const out: number[] = [];
  let b = 0;
  for (const s of segmenter.segment(text)) {
    const end = s.index + s.segment.length;
    while (b < breaks.length && breaks[b]! <= s.index) b++;
    out.push(s.index);
    while (b < breaks.length && breaks[b]! < end) out.push(breaks[b++]!);
  }
  return out;
};

/** The grapheme `offset` is in, as [start, end) in UTF-16 code units; at or past the end, an empty one there. */
export const graphemeAt = (text: string, offset: number, breaks: readonly number[] = []): { start: number; end: number } => {
  if (offset >= text.length) return { start: text.length, end: text.length };
  const s = segmenter.segment(text).containing(Math.max(0, offset));
  if (!s) return { start: offset, end: offset + 1 };
  let start = s.index;
  let end = s.index + s.segment.length;
  for (const b of breaks) {
    if (b > start && b <= offset) start = b;
    else if (b > offset && b < end) end = b;
  }
  return { start, end };
};

/** The start of the grapheme `offset` is in; the end of the text stays the end. */
export const snapToGrapheme = (text: string, offset: number, breaks: readonly number[] = []): number => graphemeAt(text, offset, breaks).start;
