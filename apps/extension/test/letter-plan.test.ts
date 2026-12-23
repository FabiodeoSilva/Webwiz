import { describe, expect, it } from "vitest";
import { LETTER_LIGATURES, LETTER_LIMITS, LETTER_SCRIPTS } from "@webwiz/content";
import { letterPlan, type LetterRules } from "@webwiz/adapters";

// P2 B1: which words break into letters, and where (the plan's "Scripts" section).
const RULES: LetterRules = { scripts: LETTER_SCRIPTS, ligatures: LETTER_LIGATURES, maxLetters: LETTER_LIMITS.maxLetters };
const pieces = (text: string) => {
  const p = letterPlan(text, RULES);
  if (!p.split) return p.reason;
  return p.starts.map((s, i) => text.slice(s, p.starts[i + 1] ?? text.length));
};

describe("letter plans", () => {
  it("Latin, Greek and Cyrillic break into each letter", () => {
    expect(pieces("Toaster")).toEqual(["T", "o", "a", "s", "t", "e", "r"]);
    expect(pieces("λόγος")).toEqual(["λ", "ό", "γ", "ο", "ς"]);
    expect(pieces("тостер")).toEqual(["т", "о", "с", "т", "е", "р"]);
    expect(pieces("A380")).toEqual(["A", "3", "8", "0"]);
  });

  it("a letter keeps its combining marks", () => {
    expect(pieces("cafe\u0301")).toEqual(["c", "a", "f", "e\u0301"]);
    expect(pieces("n\u0303o\u0308")).toEqual(["n\u0303", "o\u0308"]);
  });

  it("an emoji joined with zero-width joiners, or a flag, is one letter", () => {
    expect(pieces("a\u{1F468}\u200D\u{1F469}\u200D\u{1F467}b")).toEqual(["a", "\u{1F468}\u200D\u{1F469}\u200D\u{1F467}", "b"]);
    expect(pieces("\u{1F1EB}\u{1F1F7}\u{1F1E9}\u{1F1EA}")).toEqual(["\u{1F1EB}\u{1F1F7}", "\u{1F1E9}\u{1F1EA}"]);
  });

  it("Hebrew breaks into letters, with their points, right to left", () => {
    const p = letterPlan("שָׁלוֹם", RULES);
    expect(p.split && p.rtl).toBe(true);
    expect(pieces("שָׁלוֹם")).toEqual(["שָׁ", "ל", "וֹ", "ם"]);
    expect(letterPlan("Toaster", RULES)).toMatchObject({ split: true, rtl: false });
  });

  it("CJK breaks into each character", () => {
    expect(pieces("漢字")).toEqual(["漢", "字"]);
    expect(pieces("ひらがな")).toEqual(["ひ", "ら", "が", "な"]);
    expect(pieces("한국어")).toEqual(["한", "국", "어"]);
  });

  it("Devanagari breaks only where the shaper doesn't join; a joined boundary keeps the word whole", () => {
    expect(pieces("कमल")).toEqual(["क", "म", "ल"]);
    // A conjunct: either one grapheme (newer Unicode tables) or a boundary after the virama, never split there.
    const p = pieces("नमस्ते");
    if (Array.isArray(p)) for (const g of p) expect(g.endsWith("\u094D")).toBe(false);
    else expect(p).toBe("joined");
    expect(pieces("क\u094D\u200Dष")).not.toEqual(expect.arrayContaining(["क\u094D"]));
  });

  it("cursive and complex-shaping scripts stay whole", () => {
    expect(pieces("سلام")).toBe("script");
    expect(pieces("ܫܠܡܐ")).toBe("script");
    expect(pieces("বাংলা")).toBe("script");
    expect(pieces("ภาษา")).toBe("script");
  });

  it("mixed directions, ligatures, one letter, too many letters or a script not listed stay whole", () => {
    expect(pieces("abשל")).toBe("mixed-direction");
    expect(pieces("office")).toBe("ligature");
    expect(pieces("flow")).toBe("ligature");
    expect(pieces("a")).toBe("single");
    expect(pieces("a".repeat(65))).toBe("long");
    expect(pieces("a".repeat(64))).toHaveLength(64);
    expect(pieces("ᚠᚢᚦ")).toBe("script"); // Runic: not in the list
    expect(pieces("a-b")).toBe("script"); // punctuation inside a word
  });

  it("is deterministic for a given text", () => {
    expect(letterPlan("Toaster", RULES)).toEqual(letterPlan("Toaster", RULES));
  });
});
