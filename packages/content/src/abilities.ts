// What each character class can do (ADR-023, decision 5; ADR-024, decision 3). Data only.
//
// A grab lifts from text a grapheme ("character", ADR-020's text breaks), the word
// under the point ("word"), or the whole element ("element"), never more than the
// element's rule allows (`lift` in classifier.ts: paragraph text is always lifted a
// word at a time or less). Elements without text (images) are lifted whole whatever
// the granularity. The player chooses per grab (E takes the word, a click the
// character); `grabs` lists what a class allows, so later classes can restrict it.
// Classes with their own throw strength come before M3.

export type GrabGranularity = "character" | "word" | "element";
export type CharacterClass = "wizard";

export type ClassAbilities = {
  grabs: readonly GrabGranularity[];
};

export const ABILITIES: Readonly<Record<CharacterClass, ClassAbilities>> = {
  wizard: { grabs: ["character", "word", "element"] },
};
