// Letters (P2 B1): whether a live word breaks into letters, and where. Pure: the rules are
// content's data (the plan's "Scripts" section), passed in, since adapters import only protocol.
// The extension measures each letter's box afterwards; a letter it can't measure safely keeps
// the whole word whole.
import { graphemeStarts } from "./grapheme.js";

export type LetterRules = {
  /** By Unicode script name: "letters", "graphemes" (only where the shaper doesn't join) or "whole". */
  scripts: Readonly<Record<string, "letters" | "graphemes" | "whole">>;
  /** Sequences a font may draw as one glyph: a word with one stays whole. */
  ligatures: readonly string[];
  maxLetters: number;
};

export type LetterPlan =
  | { split: true; starts: number[]; rtl: boolean }
  | { split: false; reason: "single" | "long" | "script" | "joined" | "ligature" | "mixed-direction" };

const RTL_SCRIPTS = new Set(["Hebrew", "Arabic", "Syriac", "Thaana", "Nko", "Mandaic", "Adlam"]);
/** Neutral letters: digits, emoji and flags break apart without changing shape, in any script's word. */
const NEUTRAL = /^(?:\p{Nd}|\p{Extended_Pictographic}|\p{Regional_Indicator})/u;
/** Joiners: a boundary just after one is joined by the shaper (a conjunct, a half form). */
const JOINS = /[\u094D\u200C\u200D]$/u;

type Compiled = { tests: [string, RegExp, "letters" | "graphemes" | "whole"][] };
const compiled = new WeakMap<LetterRules["scripts"], Compiled>();
const compile = (scripts: LetterRules["scripts"]): Compiled => {
  let c = compiled.get(scripts);
  if (!c) {
    c = { tests: Object.entries(scripts).map(([name, mode]) => [name, new RegExp(`^\\p{Script=${name}}`, "u"), mode]) };
    compiled.set(scripts, c);
  }
  return c;
};

/** Where `text` breaks into letters, or why it stays whole. */
export const letterPlan = (text: string, rules: LetterRules): LetterPlan => {
  const starts = graphemeStarts(text);
  if (starts.length < 2) return { split: false, reason: "single" };
  if (starts.length > rules.maxLetters) return { split: false, reason: "long" };
  const { tests } = compile(rules.scripts);
  let ltr = false, rtl = false, graphemes = false;
  for (let i = 0; i < starts.length; i++) {
    const g = text.slice(starts[i], starts[i + 1] ?? text.length);
    if (NEUTRAL.test(g)) continue;
    const hit = tests.find(([, re]) => re.test(g));
    if (!hit || hit[2] === "whole") return { split: false, reason: "script" };
    if (hit[2] === "graphemes") graphemes = true;
    if (RTL_SCRIPTS.has(hit[0])) rtl = true;
    else ltr = true;
  }
  if (ltr && rtl) return { split: false, reason: "mixed-direction" };
  if (graphemes) {
    for (let i = 1; i < starts.length; i++) if (JOINS.test(text.slice(starts[i - 1], starts[i]))) return { split: false, reason: "joined" };
  }
  if (rules.ligatures.some((l) => text.includes(l))) return { split: false, reason: "ligature" };
  return { split: true, starts, rtl };
};
