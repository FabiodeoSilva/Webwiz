// S11's layout matrix (ADR-020, decision 5): the full matrix on pushes to main, and
// a pairwise cover on pull requests, every valid pair of values in at least one layout.
import { findPage, type Engine, type Skin } from "@webwiz/test-fixtures";

export type TextSize = "small" | "standard" | "large" | "regular" | "xlarge";
export type Layout = { page: string; engine: Engine; skin: Skin; width: number; textSize: TextSize; dpr: number };

export const PAGES = ["Photosynthesis", "Pythagorean_theorem", "Hebrew_alphabet", "Chinese_characters", "Emoji", "United_States"];
const DESKTOP = [768, 1280, 1920, 2560];
const WIDTHS: Record<Skin, number[]> = { "vector-2022": DESKTOP, vector: DESKTOP, minerva: [360, 768] };
// The reader's own text-size setting. Legacy Vector has none: only the browser's.
const TEXT_SIZES: Record<Skin, TextSize[]> = {
  "vector-2022": ["small", "standard", "large"],
  vector: ["standard"],
  minerva: ["small", "regular", "large", "xlarge"],
};
const SKINS: Skin[] = ["vector-2022", "vector", "minerva"];
const ENGINES: Engine[] = ["legacy", "parsoid"];
const DPRS = [1, 2];

/** Every valid layout, in a fixed order: each skin at its widths and text sizes, in every engine captured in it. */
export const fullMatrix = (): Layout[] => {
  const all: Layout[] = [];
  for (const page of PAGES)
    for (const skin of SKINS)
      for (const engine of ENGINES) {
        if (!findPage(page, engine, skin)) continue;
        for (const width of WIDTHS[skin])
          for (const textSize of TEXT_SIZES[skin]) for (const dpr of DPRS) all.push({ page, engine, skin, width, textSize, dpr });
      }
  return all;
};

const DIMENSIONS = ["page", "engine", "skin", "width", "textSize", "dpr"] as const;

/** The pairs of values a layout covers, as strings. */
const pairsOf = (l: Layout): string[] => {
  const out: string[] = [];
  for (let i = 0; i < DIMENSIONS.length; i++)
    for (let j = i + 1; j < DIMENSIONS.length; j++) {
      const a = DIMENSIONS[i]!;
      const b = DIMENSIONS[j]!;
      out.push(`${a}=${l[a]}|${b}=${l[b]}`);
    }
  return out;
};

/**
 * A pairwise cover chosen from the valid layouts, greedily (the layout covering the
 * most pairs not yet covered, the first such on a tie): deterministic, and every pair
 * that occurs in a valid layout is covered, since every candidate is valid.
 */
export const pairwiseMatrix = (all: Layout[] = fullMatrix()): Layout[] => {
  const pairs = all.map(pairsOf);
  const uncovered = new Set(pairs.flat());
  const chosen: Layout[] = [];
  while (uncovered.size > 0) {
    let best = -1;
    let bestGain = 0;
    pairs.forEach((p, i) => {
      const gain = p.filter((x) => uncovered.has(x)).length;
      if (gain > bestGain) [best, bestGain] = [i, gain];
    });
    chosen.push(all[best]!);
    for (const x of pairs[best]!) uncovered.delete(x);
  }
  return chosen;
};

/** The class on <html> that the reader's text-size setting sets; null where the skin has none. */
export const textSizeClass = (skin: Skin, size: TextSize): { pattern: RegExp; name: string } | null => {
  if (skin === "vector-2022") {
    const level = { small: 0, standard: 1, large: 2 }[size as "small" | "standard" | "large"];
    return { pattern: /^vector-feature-custom-font-size-clientpref-\d+$/, name: `vector-feature-custom-font-size-clientpref-${level}` };
  }
  if (skin === "minerva") return { pattern: /^mf-font-size-clientpref-\w+$/, name: `mf-font-size-clientpref-${size}` };
  return null;
};

export const layoutName = (l: Layout) => `${l.page} (${l.engine}, ${l.skin}) ${l.width} px, text ${l.textSize}, ${l.dpr}x`;
