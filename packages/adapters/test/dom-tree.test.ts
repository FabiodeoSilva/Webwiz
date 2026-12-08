// The adapter's DOM → tree conversion must give exactly the blocks a parse of the
// same HTML gives (what tests and, later, the server use), on real captured pages.
import { createNormalizer, normalize, spanViolations, type NormNode } from "@webwiz/protocol";
import { manifest, pageHtml } from "@webwiz/test-fixtures";
import { Window } from "happy-dom";
import { parse } from "parse5";
import type { DefaultTreeAdapterMap } from "parse5";
import { describe, expect, it } from "vitest";
import { contentRoot, toNormTree } from "../src/index.js";

type P5 = DefaultTreeAdapterMap["childNode"] | DefaultTreeAdapterMap["document"];
const fromParse5 = (n: P5): NormNode<never> | null => {
  if (n.nodeName === "#text") return { type: "text", text: (n as { value: string }).value };
  if (!("tagName" in n)) return null;
  const attrs = Object.fromEntries(n.attrs.map((a) => [a.name, a.value]));
  return {
    type: "element",
    tag: n.tagName,
    classes: (attrs["class"] ?? "").split(/[\t\n\f\r ]+/).filter(Boolean),
    attrs,
    children: n.childNodes.map((c) => fromParse5(c as P5)).filter((c): c is NormNode<never> => c !== null),
  };
};
const findRoot = (n: P5): P5 | null => {
  if ("attrs" in n && n.attrs.some((a) => a.name === "id" && a.value === "mw-content-text")) {
    const inner = n.childNodes.find((c) => "attrs" in c && c.attrs.some((a) => a.name === "class" && a.value.split(/[\t\n\f\r ]+/).includes("mw-parser-output")));
    if (inner) return inner as P5;
  }
  for (const c of "childNodes" in n ? n.childNodes : []) {
    const r = findRoot(c as P5);
    if (r) return r;
  }
  return null;
};

describe.each(manifest().pages.map((p) => [p.pageName, p] as const))("toNormTree on the captured %s", (_name, page) => {
  const html = pageHtml(page);
  const doc = new new Window({ url: page.url }).DOMParser().parseFromString(html, "text/html") as unknown as Document;
  const root = contentRoot(doc);
  const tree = toNormTree(root as Element);

  it("gives the same blocks as parsing the HTML", () => {
    const expected = normalize(fromParse5(findRoot(parse(html)) as P5) as NormNode<never>);
    const got = normalize(tree);
    expect(got.length).toBeGreaterThan(20);
    expect(got.map((b) => [b.kind, b.text, b.key])).toEqual(expected.map((b) => [b.kind, b.text, b.key]));
  });

  it("points blocks at their elements and spans at their text nodes (a formula's at its math element)", () => {
    const blocks = normalize(tree, { spans: true });
    for (const b of blocks) {
      expect((b.el as Element).nodeType).toBe(1);
      for (const s of b.spans ?? []) {
        if (s.formula) expect((s.node as Element).localName).toBe("math");
        else expect((s.node as Node).nodeType).toBe(3);
        expect((b.el as Element).contains(s.node as Node)).toBe(true);
      }
    }
    const withSpans = blocks.filter((b) => b.spans !== undefined).length;
    expect(withSpans / blocks.length).toBeGreaterThan(0.98); // Wikipedia's text is NFC almost everywhere
  });

  it("keeps every span's round-trip invariants (ADR-001 offset map)", () => {
    const failures = normalize(tree, { spans: true }).flatMap((b) =>
      spanViolations(b, (node) => (node as Node).nodeValue ?? "").map((v) => `block ${b.index} (${b.text.slice(0, 30)}…): ${v}`),
    );
    expect(failures.slice(0, 5)).toEqual([]);
  });

  it("gives the same blocks when normalized in slices, on a tree converted lazily", () => {
    const sliced = createNormalizer(toNormTree(root as Element), { spans: true });
    let pauses = 0;
    while (!sliced.step(() => true)) pauses++;
    const whole = normalize(toNormTree(root as Element), { spans: true });
    expect(pauses).toBeGreaterThan(20);
    expect(sliced.blocks().map((b) => [b.kind, b.text, b.key, b.occ, b.ord, b.sectionPath, b.el, b.spans?.length])).toEqual(
      whole.map((b) => [b.kind, b.text, b.key, b.occ, b.ord, b.sectionPath, b.el, b.spans?.length]),
    );
  });
});
