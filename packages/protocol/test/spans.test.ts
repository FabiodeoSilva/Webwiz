// normalize(root, { spans: true }): which DOM text nodes each block's text came
// from, and where every character of those nodes lands in the normalized text.
// The adapter uses this to give platforms their character ranges and, in S11, to
// turn anchors into DOM ranges.
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { normalize, type NormBlock, type NormNode } from "../src/index.js";
import { contentTree } from "./support/html.js";

const page = (body: string) => `<!doctype html><html><body><div class="mw-parser-output">${body}</div></body></html>`;

/** Every text node's raw text, by ref, from a tree. */
const rawTexts = (node: NormNode<string>, out = new Map<string, string>()): Map<string, string> => {
  if (node.type === "text") {
    if (node.ref) out.set(node.ref, node.text);
  } else for (const c of node.children) rawTexts(c, out);
  return out;
};

/** The core property: each non-space character maps to that same character. */
const checkBlock = (block: NormBlock<string>, raw: Map<string, string>) => {
  let lastEnd = 0;
  for (const span of block.spans ?? []) {
    if (span.formula) {
      // A formula: its math element, one U+FFFC.
      expect(span.norm.length).toBe(2);
      expect(block.text[span.norm[0] as number]).toBe("\uFFFC");
      expect(span.norm[1]).toBe((span.norm[0] as number) + 1);
      lastEnd = span.norm[1] as number;
      continue;
    }
    const text = raw.get(span.node) ?? "";
    expect(span.norm.length).toBe(text.length + 1);
    expect(span.norm[0]).toBeGreaterThanOrEqual(lastEnd); // spans in order, not overlapping
    for (let k = 0; k < text.length; k++) {
      const n = span.norm[k] as number;
      expect(n).toBeLessThanOrEqual(span.norm[k + 1] as number); // monotonic
      if (!/\s/.test(text[k] as string)) expect(block.text[n]).toBe(text[k]);
    }
    lastEnd = span.norm[text.length] as number;
    expect(lastEnd).toBeLessThanOrEqual(block.text.length);
  }
};

describe("normalize spans", () => {
  it("give a formula one span: its math element, as one U+FFFC", () => {
    const tree = contentTree(page(`<p>x <math><mi>a</mi><mo>=</mo><mi>b</mi></math> y</p>`));
    const [b] = normalize(tree, { spans: true });
    expect(b?.text).toBe("x \uFFFC y");
    const formula = b?.spans?.find((s) => s.formula);
    expect(formula?.node).toBe("math");
    expect([...formula!.norm]).toEqual([2, 3]);
    checkBlock(b!, rawTexts(tree));
  });

  it("are left out unless asked for, so the protocol output is unchanged", () => {
    const [b] = normalize(contentTree(page("<p>Text</p>")));
    expect(b && "spans" in b).toBe(false);
  });

  it("map each text node's offsets through spacing, collapsing and trimming", () => {
    const tree = contentTree(page("<p>  A <b>bold</b>ly   linked </p>"));
    const [b] = normalize(tree, { spans: true });
    expect(b?.text).toBe("A boldly linked");
    expect(b?.spans?.map((s) => [...s.norm])).toEqual([
      [0, 0, 0, 1, 2], // "  A " → leading spaces trimmed to 0; "A" at 0; the space at 1
      [2, 3, 4, 5, 6], // "bold" at 2–5
      [6, 7, 8, 8, 8, 9, 10, 11, 12, 13, 14, 15, 15], // "ly   linked " → runs collapse; the trailing space trims to the end
    ]);
  });

  it("leave out skipped subtrees and give nested blocks' text to the nested block", () => {
    const tree = contentTree(page('<ul><li>Outer<sup class="reference">[1]</sup><ul><li>Inner</li></ul> tail</li></ul>'));
    const raw = rawTexts(tree);
    const [outer, inner] = normalize(tree, { spans: true });
    expect(outer?.spans?.map((s) => raw.get(s.node))).toEqual(["Outer", " tail"]);
    expect(inner?.spans?.map((s) => raw.get(s.node))).toEqual(["Inner"]);
  });

  it("are left out for a block whose text NFC would change, rather than being wrong", () => {
    const [b] = normalize(contentTree(page("<p>Café au lait</p>")), { spans: true });
    expect(b?.text).toBe("Café au lait");
    expect(b?.spans).toBeUndefined();
  });

  it("map every character of the golden pages correctly", () => {
    const dir = new URL("./golden/", import.meta.url);
    const files = readdirSync(dir).filter((f) => f.endsWith(".html"));
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) {
      const tree = contentTree(readFileSync(new URL(f, dir), "utf8"));
      const raw = rawTexts(tree);
      const blocks = normalize(tree, { spans: true });
      const plain = normalize(tree);
      expect(blocks.map((b) => b.text)).toEqual(plain.map((b) => b.text)); // spans never change the text
      for (const b of blocks) {
        expect(b.spans, `spans for "${b.text.slice(0, 30)}"`).toBeDefined(); // Wikipedia text is NFC already
        checkBlock(b, raw);
      }
    }
  });
});
