// Ruling 6 on the week 5 report: ADR-020's revision rates are regression floors, not
// targets; excluded characters get ceilings per page and per category. The table
// holds the most each spec excluded in main's CI at normalization v5 (ae5bee4: the
// main suite at 1280 and 360 px; the full matrix, every layout per page, engine and skin),
// out of 200 sampled anchors per layout. A ceiling is that most plus a margin of
// max(2, 10%), so a category never seen allows 2. Raise a number only with the
// change that causes it, in the same PR, saying why. Pages captured later (M2 S3's
// kitchen walk) were measured where they were added: one seeded run per width, locally.
export type Excluded = Record<"hidden" | "boundary" | "invisible" | "unspaced" | "collapsed" | "covered", number>;

const ceiling = (most: number) => most + Math.max(2, Math.ceil(most * 0.1));

/** e2e/anchors.spec.ts, by "page/engine". */
export const MAIN_SUITE_MOST: Record<string, Excluded> = {
  "Blender_(appliance)/legacy": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 3, covered: 0 },
  "Bread_machine/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 2, covered: 2 },
  "Chinese_characters/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 2, covered: 0 },
  "Coffeemaker/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 5, covered: 1 },
  "Deep_fryer/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 2, covered: 1 },
  "Emoji/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 5, covered: 3 },
  "Food_processor/legacy": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 5, covered: 1 },
  "Hebrew_alphabet/legacy": { hidden: 0, boundary: 3, invisible: 0, unspaced: 1, collapsed: 1, covered: 1 },
  "Juicer/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 1, covered: 1 },
  "Kettle/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 6, covered: 1 },
  "Kettle/parsoid": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 6, covered: 1 },
  "List_of_tea_companies/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 0, covered: 0 },
  "List_of_tea_companies/parsoid": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 0, covered: 0 },
  "Mount_Everest/legacy": { hidden: 0, boundary: 2, invisible: 0, unspaced: 0, collapsed: 6, covered: 3 },
  "Mount_Everest/parsoid": { hidden: 0, boundary: 2, invisible: 0, unspaced: 0, collapsed: 6, covered: 4 },
  "Photosynthesis/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 2, covered: 1 },
  "Photosynthesis/parsoid": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 2, covered: 2 },
  "Pythagorean_theorem/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 2, covered: 1 },
  "Pythagorean_theorem/parsoid": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 2, covered: 1 },
  "Rice_cooker/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 9, covered: 0 },
  "Toaster/legacy": { hidden: 4, boundary: 0, invisible: 0, unspaced: 0, collapsed: 4, covered: 0 },
  "Toaster/parsoid": { hidden: 4, boundary: 0, invisible: 0, unspaced: 0, collapsed: 4, covered: 1 },
  "United_States/legacy": { hidden: 2, boundary: 0, invisible: 0, unspaced: 0, collapsed: 3, covered: 1 },
  "United_States/parsoid": { hidden: 2, boundary: 0, invisible: 0, unspaced: 0, collapsed: 3, covered: 2 },
  "Waffle_iron/legacy": { hidden: 0, boundary: 0, invisible: 0, unspaced: 0, collapsed: 3, covered: 0 },
};

/** e2e/anchors-matrix.spec.ts, by "page/engine/skin". */
export const MATRIX_MOST: Record<string, Excluded> = {
  "Chinese_characters/legacy/minerva": { hidden: 0, boundary: 1, invisible: 0, unspaced: 0, collapsed: 2, covered: 2 },
  "Chinese_characters/legacy/vector": { hidden: 0, boundary: 1, invisible: 0, unspaced: 0, collapsed: 1, covered: 0 },
  "Chinese_characters/legacy/vector-2022": { hidden: 0, boundary: 1, invisible: 0, unspaced: 0, collapsed: 4, covered: 1 },
  "Emoji/legacy/minerva": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 5, covered: 2 },
  "Emoji/legacy/vector": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 3, covered: 2 },
  "Emoji/legacy/vector-2022": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 3, covered: 2 },
  "Hebrew_alphabet/legacy/minerva": { hidden: 0, boundary: 1, invisible: 0, unspaced: 1, collapsed: 4, covered: 7 },
  "Hebrew_alphabet/legacy/vector": { hidden: 0, boundary: 1, invisible: 0, unspaced: 1, collapsed: 4, covered: 6 },
  "Hebrew_alphabet/legacy/vector-2022": { hidden: 0, boundary: 1, invisible: 0, unspaced: 1, collapsed: 5, covered: 5 },
  "Photosynthesis/legacy/minerva": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 3, covered: 0 },
  "Photosynthesis/legacy/vector": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 3, covered: 0 },
  "Photosynthesis/legacy/vector-2022": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 4, covered: 1 },
  "Photosynthesis/parsoid/vector-2022": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 4, covered: 1 },
  "Pythagorean_theorem/legacy/minerva": { hidden: 1, boundary: 1, invisible: 0, unspaced: 0, collapsed: 4, covered: 1 },
  "Pythagorean_theorem/legacy/vector": { hidden: 1, boundary: 1, invisible: 0, unspaced: 0, collapsed: 1, covered: 0 },
  "Pythagorean_theorem/legacy/vector-2022": { hidden: 1, boundary: 1, invisible: 0, unspaced: 0, collapsed: 3, covered: 0 },
  "Pythagorean_theorem/parsoid/vector-2022": { hidden: 1, boundary: 1, invisible: 0, unspaced: 0, collapsed: 3, covered: 2 },
  "United_States/legacy/minerva": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 1, covered: 1 },
  "United_States/legacy/vector": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 4, covered: 1 },
  "United_States/legacy/vector-2022": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 3, covered: 1 },
  "United_States/parsoid/vector-2022": { hidden: 1, boundary: 0, invisible: 0, unspaced: 0, collapsed: 3, covered: 3 },
};

/** The categories over their ceiling, as "category: count > ceiling"; empty when all hold. */
export const overCeilings = (excluded: Record<string, number>, most: Excluded | undefined): string[] => {
  if (!most) return ["no calibrated ceilings for this page"];
  return Object.entries(excluded)
    .filter(([category, n]) => n > ceiling(most[category as keyof Excluded] ?? 0))
    .map(([category, n]) => `${category}: ${n} > ${ceiling(most[category as keyof Excluded] ?? 0)}`);
};
