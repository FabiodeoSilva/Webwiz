// Span round-trip invariants on generated trees: random mixes of words, spaces
// of every kind, inline and spacing elements, nested and skipped blocks.
import { describe, expect, it } from "vitest";
import { normalize, spanViolations, type NormNode } from "../src/index.js";

/** A seeded generator, so failures replay (no Math.random in protocol). */
const rng = (seed: number) => () => {
  seed = (seed * 1103515245 + 12345) & 0x7fffffff;
  return seed / 0x80000000;
};

const PIECES = ["word", "Kettle", "é", "éx", "日本", "😀", " ", "  ", "\n", "\t", " ", " ", ",", "x"];
const INLINE = ["b", "i", "a", "span", "sup"];
const SPACING = ["br", "div", "small"];

const gen = (r: () => number, depth: number, texts: Map<string, string>): NormNode<string>[] => {
  const out: NormNode<string>[] = [];
  const n = 1 + Math.floor(r() * 5);
  for (let i = 0; i < n; i++) {
    const roll = r();
    if (roll < 0.55 || depth > 3) {
      let t = "";
      for (let j = Math.floor(r() * 4); j >= 0; j--) t += PIECES[Math.floor(r() * PIECES.length)];
      const ref = `t${texts.size}`;
      texts.set(ref, t);
      out.push({ type: "text", text: t, ref });
    } else {
      const pool = roll < 0.8 ? INLINE : roll < 0.92 ? SPACING : ["p", "li"];
      const tag = pool[Math.floor(r() * pool.length)] as string;
      const classes = r() < 0.05 ? ["reference"] : [];
      out.push({ type: "element", tag, classes, attrs: {}, children: gen(r, depth + 1, texts) });
    }
  }
  return out;
};

describe("span round-trip invariants (ADR-001 offset map)", () => {
  it("hold on 2,000 generated articles", () => {
    let checked = 0;
    const failures: string[] = [];
    for (let seed = 1; seed <= 2000; seed++) {
      const r = rng(seed);
      const texts = new Map<string, string>();
      const blocks = Array.from({ length: 3 }, () => ({ type: "element" as const, tag: "p", classes: [], attrs: {}, children: gen(r, 0, texts) }));
      const root: NormNode<string> = { type: "element", tag: "div", classes: ["mw-parser-output"], attrs: {}, children: blocks };
      for (const block of normalize(root, { spans: true })) {
        if (!block.spans) continue;
        checked++;
        const v = spanViolations(block, (ref) => texts.get(ref) ?? "");
        if (v.length) failures.push(`seed ${seed}, block ${block.index}: ${v.slice(0, 2).join("; ")}`);
      }
    }
    expect(failures.slice(0, 5)).toEqual([]);
    expect(checked).toBeGreaterThan(3000);
  });

  it("catch a broken map", () => {
    const root: NormNode<string> = { type: "element", tag: "p", classes: [], attrs: {}, children: [{ type: "text", text: " ab  c ", ref: "t" }] };
    const [block] = normalize(root, { spans: true });
    expect(spanViolations(block!, () => " ab  c ")).toEqual([]);
    const broken = { ...block!, spans: [{ node: "t", norm: Uint32Array.from([0, 1, 0, 2, 2, 3, 4, 4]) }] };
    expect(spanViolations(broken, () => " ab  c ").length).toBeGreaterThan(0);
  });
});
