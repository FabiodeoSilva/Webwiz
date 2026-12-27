// The owner (2026-12-27): no purple anywhere in our interface. The game's panels, labels and
// highlights use the lab's night palette: dark ink, bone text, a brass accent.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

const dir = new URL("../src/", import.meta.url);
const sources = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"));

/** True for a colour a person would call purple or violet: hue 240–310°, clearly saturated. */
const purple = (r: number, g: number, b: number) => {
  const max = Math.max(r, g, b), min = Math.min(r, g, b), c = max - min;
  if (c < 40) return false;
  const h = max === r ? ((g - b) / c + 6) % 6 : max === g ? (b - r) / c + 2 : (r - g) / c + 4;
  return h * 60 >= 240 && h * 60 <= 310;
};
const colours = (text: string) => [...text.matchAll(/#([0-9a-f]{6})\b|rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/gi)].map((m) => {
  const [r, g, b] = m[1] ? [0, 2, 4].map((i) => parseInt(m[1]!.slice(i, i + 2), 16)) : [m[2], m[3], m[4]].map(Number);
  return { text: m[0], r: r!, g: g!, b: b! };
});

describe("our interface's colours", () => {
  it("has no purple in any of the game's drawn interface", () => {
    expect(sources.length).toBeGreaterThan(10);
    const found = sources.flatMap((f) => colours(readFileSync(new URL(f, dir), "utf8")).filter((c) => purple(c.r, c.g, c.b)).map((c) => `${f}: ${c.text}`));
    expect(found).toEqual([]);
  });
  it("knows purple when it sees it", () => {
    expect(colours("#2b2460 rgba(43, 36, 96, .9) #6c60c8").every((c) => purple(c.r, c.g, c.b))).toBe(true);
    expect(colours("#141a23 #c4a774 #3d4f63 #f3eee4 #2b2b2b").some((c) => purple(c.r, c.g, c.b))).toBe(false);
  });
});
