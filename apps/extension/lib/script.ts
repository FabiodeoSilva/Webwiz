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
