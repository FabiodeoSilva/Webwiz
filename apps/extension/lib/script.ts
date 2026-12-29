// The writing a text is in, by its first letter that has one (the lab's readings: Latin words break
// into letters, Arabic and Japanese stay whole). Unicode script properties; nothing else.
export const scriptOf = (text: string): "latin" | "arabic" | "cjk" | "other" => {
  for (const ch of text) {
    if (/\p{Script=Latin}/u.test(ch)) return "latin";
    if (/\p{Script=Arabic}/u.test(ch)) return "arabic";
    if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(ch)) return "cjk";
  }
  return "other";
};

/**
 * How many Arabic and Japanese words there are in these texts, as the game splits them (a word
 * segmenter): what a "stays whole" check compares its pieces with (owner, 2026-12-29).
 */
export const wordsByScript = (texts: readonly string[], lang?: string): { arabic: number; cjk: number } => {
  const out = { arabic: 0, cjk: 0 };
  const seg = new Intl.Segmenter(lang, { granularity: "word" });
  for (const text of texts) for (const w of seg.segment(text)) {
    if (!w.isWordLike) continue;
    const s = scriptOf(w.segment);
    if (s === "arabic" || s === "cjk") out[s]++;
  }
  return out;
};
