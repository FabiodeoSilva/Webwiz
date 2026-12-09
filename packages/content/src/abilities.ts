// What each character class can do (ADR-023, decision 5). Data only.
//
// `grab` is how much a grab lifts from text: a grapheme ("character", ADR-020's
// text breaks), the word under the point ("word"), or the whole element
// ("element"), never more than the element's rule allows (`lift` in classifier.ts:
// paragraph text is always lifted a word at a time or less). Elements without text
// (images) are lifted whole whatever the setting. M1 has one class, the wizard,
// who grabs words. Classes with their own throw strength come before M3.

export type GrabGranularity = "character" | "word" | "element";
export type CharacterClass = "wizard";

export type ClassAbilities = {
  grab: GrabGranularity;
};

export const ABILITIES: Readonly<Record<CharacterClass, ClassAbilities>> = {
  wizard: { grab: "word" },
};
