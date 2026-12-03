// Grapheme boundaries, for making anchors (ADR-020): an anchor lands on a whole
// user-perceived character (a letter with its combining marks, an emoji sequence),
// never inside one. Intl.Segmenter follows the browser's Unicode tables, which change
// between versions, so this runs only where an anchor is made, on this device. The
// offset it gives is then stored as is: resolving never snaps again, and the
// protocol's only boundary rule is the code point (codePointStart).
const segmenter = new Intl.Segmenter("und", { granularity: "grapheme" });

// One difference from the browser's own caret, which follows the rule before Unicode
// 11: a skin-tone modifier joins only an emoji that takes one (U+1F44B 👋🏼), so one
// after anything else (a space, a letter: Emoji's code chart) is a character of its
// own. Intl.Segmenter joins it to whatever comes before. Found by S11's layout matrix.
const MODIFIER = /\p{Emoji_Modifier}/u;
const MODIFIER_BASE = /\p{Emoji_Modifier_Base}/u;

/** A segment's start, then wherever a modifier without a base splits it. */
const splits = (text: string, start: number, end: number): number[] => {
  const out = [start];
  for (let i = start; i < end; ) {
    const cp = text.codePointAt(i)!;
    const width = cp > 0xffff ? 2 : 1;
    if (i > start && MODIFIER.test(String.fromCodePoint(cp))) {
      const low = text.charCodeAt(i - 1);
      const before = text.codePointAt(low >= 0xdc00 && low <= 0xdfff && i - 2 >= start ? i - 2 : i - 1)!;
      if (!MODIFIER_BASE.test(String.fromCodePoint(before))) out.push(i);
    }
    i += width;
  }
  return out;
};

/** Where each grapheme starts, in UTF-16 code units. */
export const graphemeStarts = (text: string): number[] =>
  Array.from(segmenter.segment(text), (s) => splits(text, s.index, s.index + s.segment.length)).flat();

/** The grapheme `offset` is in, as [start, end) in UTF-16 code units; at or past the end, an empty one there. */
export const graphemeAt = (text: string, offset: number): { start: number; end: number } => {
  if (offset >= text.length) return { start: text.length, end: text.length };
  const s = segmenter.segment(text).containing(Math.max(0, offset));
  if (!s) return { start: offset, end: offset + 1 };
  const end = s.index + s.segment.length;
  const starts = splits(text, s.index, end);
  let at = 0;
  while (at + 1 < starts.length && starts[at + 1]! <= offset) at++;
  return { start: starts[at]!, end: starts[at + 1] ?? end };
};

/** The start of the grapheme `offset` is in; the end of the text stays the end. */
export const snapToGrapheme = (text: string, offset: number): number => graphemeAt(text, offset).start;
