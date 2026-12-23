// Letters (P2 B1; the plan's "Scripts" section, the owner's default): which words break into
// letters inside the live zone. Data only: the adapters read it, and nothing here runs.

/**
 * How a script's words break:
 * - `letters`: every grapheme is a letter (breaking doesn't change its shape);
 * - `graphemes`: only at grapheme boundaries the shaper doesn't join (no virama, ZWJ or ZWNJ
 *   across the boundary), and otherwise the word stays whole;
 * - `whole`: letters join or reshape, so the word stays one piece.
 * A script not listed stays whole (deny by default).
 */
export type LetterSplit = "letters" | "graphemes" | "whole";

/** By Unicode script name (the `\p{Script=…}` property value). */
export const LETTER_SCRIPTS: Readonly<Record<string, LetterSplit>> = {
  Latin: "letters",
  Greek: "letters",
  Cyrillic: "letters",
  Hebrew: "letters",
  Armenian: "letters",
  Georgian: "letters",
  Han: "letters",
  Hiragana: "letters",
  Katakana: "letters",
  Hangul: "letters",
  Bopomofo: "letters",
  Devanagari: "graphemes",
  Arabic: "whole",
  Syriac: "whole",
  Thaana: "whole",
  Nko: "whole",
  Mongolian: "whole",
  Mandaic: "whole",
  Adlam: "whole",
  Bengali: "whole",
  Gurmukhi: "whole",
  Gujarati: "whole",
  Oriya: "whole",
  Tamil: "whole",
  Telugu: "whole",
  Kannada: "whole",
  Malayalam: "whole",
  Sinhala: "whole",
  Thai: "whole",
  Lao: "whole",
  Tibetan: "whole",
  Myanmar: "whole",
  Khmer: "whole",
};

/**
 * Letter sequences a font may draw as one ligature glyph (common ligatures, on by default).
 * A word that has one stays whole: its letters can't be measured apart.
 */
export const LETTER_LIGATURES: readonly string[] = ["ffi", "ffl", "ff", "fi", "fl"];

export const LETTER_LIMITS = {
  /** Most letters in one word (the U2 bond graph: at most 64 atoms); longer words stay whole. */
  maxLetters: 64,
  /** Letter boxes measured per zone read (one per grapheme); the rest wait for the next read. */
  measuresPerRead: 160,
} as const;
