import { describe, expect, it } from "vitest";
import { graphemeAt, graphemeStarts, snapToGrapheme } from "../src/index.js";

// Where anchors are made (ADR-020): on whole characters, in UTF-16 code units.
describe("grapheme boundaries", () => {
  it("are every code unit for plain text", () => {
    expect(graphemeStarts("abc")).toEqual([0, 1, 2]);
  });

  it("keep surrogate pairs, combining marks and emoji sequences whole", () => {
    expect(graphemeStarts("a\u{1F600}b")).toEqual([0, 1, 3]); // an emoji: two code units
    expect(graphemeStarts("e\u0301x")).toEqual([0, 2]); // e + combining acute
    expect(graphemeStarts("\u{1F469}\u200D\u{1F52C}!")).toEqual([0, 5]); // woman scientist: a ZWJ sequence of 5 units
    expect(graphemeStarts("\u{1F1EF}\u{1F1F5}")).toEqual([0]); // a flag: two regional indicators
  });

  it("snap an offset back to the start of the grapheme it's in", () => {
    expect(snapToGrapheme("a\u{1F600}b", 2)).toBe(1);
    expect(snapToGrapheme("a\u{1F600}b", 3)).toBe(3);
    expect(snapToGrapheme("e\u0301x", 1)).toBe(0);
    expect(snapToGrapheme("abc", 0)).toBe(0);
    expect(snapToGrapheme("abc", 3)).toBe(3); // the end of the text stays the end
    expect(snapToGrapheme("", 0)).toBe(0);
  });

  it("give the whole grapheme an offset is in", () => {
    expect(graphemeAt("a\u{1F600}b", 2)).toEqual({ start: 1, end: 3 });
    expect(graphemeAt("e\u0301x", 0)).toEqual({ start: 0, end: 2 });
    expect(graphemeAt("abc", 3)).toEqual({ start: 3, end: 3 });
  });
});

describe("graphemes and text nodes (the browser's caret never crosses one)", () => {
  it("joins a skin-tone modifier to what comes before within one text node, as Unicode and the browser do", () => {
    expect(graphemeAt("a👋🏼b", 1)).toEqual({ start: 1, end: 5 });
    expect(graphemeStarts("x 🏼 y")).toEqual([0, 1, 4, 5]);
    expect(graphemeStarts("x🏿y")).toEqual([0, 3]);
  });

  it("starts a grapheme wherever a text node starts", () => {
    // "x " in one element, "🏼 y" in the next: the modifier starts its own node.
    expect(graphemeStarts("x 🏼 y", [2])).toEqual([0, 1, 2, 4, 5]);
    expect(graphemeAt("x 🏼 y", 1, [2])).toEqual({ start: 1, end: 2 });
    expect(graphemeAt("x 🏼 y", 3, [2])).toEqual({ start: 2, end: 4 });
    expect(snapToGrapheme("x 🏼 y", 3, [2])).toBe(2);
    // A break inside a grapheme splits it; one at a boundary changes nothing.
    expect(graphemeStarts("e\u0301x", [1])).toEqual([0, 1, 2]);
    expect(graphemeStarts("abc", [1, 2])).toEqual([0, 1, 2]);
  });
});
