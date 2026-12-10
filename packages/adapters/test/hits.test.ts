// Which element a hit landed on (ADR-021, decision 2): happy-dom lays nothing out, so
// the caret path is checked through anchorOfCaret here and in Chromium end to end
// (apps/extension/e2e/reactions.spec.ts); solids and the fallback to the platform's
// block are checked with faked boxes.
import type { ClassifierRule } from "@webwiz/sim";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { anchorOfCaret, createClassifier, elementHit, elementOf, readPage } from "../src/index.js";

const RULES: readonly ClassifierRule[] = [
  // Class rules first, as in content/classifier.ts.
  { classes: ["mw-editsection"], kind: "interface", material: "crate", geometry: "none", abilities: [], inspectKey: "interface" },
  { tags: ["a"], kind: "link", material: "rope", geometry: "inline", abilities: [], inspectKey: "link" },
  { tags: ["h2"], kind: "heading", material: "stone", geometry: "platform", abilities: [], inspectKey: "heading" },
  { tags: ["p"], kind: "paragraph", material: "paper", geometry: "platform", abilities: [], inspectKey: "paragraph" },
  { tags: ["span", "b"], kind: "text", material: "paper", geometry: "inline", abilities: [], inspectKey: "text" },
  { tags: ["table", "figure"], kind: "table", material: "crate", geometry: "solid", abilities: [], inspectKey: "table" },
  { tags: ["div"], kind: "container", material: "crate", geometry: "none", abilities: [], inspectKey: "container" },
];

const page = () => {
  const doc = new new Window().DOMParser().parseFromString(
    `<!doctype html><body><div class="mw-parser-output">
      <h2 id="h"><span id="hl" class="mw-headline">History</span></h2>
      <p id="p1">A <a id="a1" href="/wiki/Bread">bread <b id="b1">hot</b></a> toaster.</p>
      <table id="t"><tbody><tr><td><table id="inner"><tr><td>x</td></tr></table></td></tr></tbody></table>
      <figure id="f"><img src="x.jpg"></figure>
      <div id="w1" class="mw-heading"><h2 id="h2">Uses</h2></div>
      <div id="w2" class="mw-heading"><h2 id="h3">Safety</h2><span class="mw-editsection">edit</span></div>
      <div id="w3"><p id="p2">one</p><p id="p3">two</p></div>
    </div></body>`,
    "text/html",
  ) as unknown as Document;
  const boxes: Record<string, [number, number, number, number]> = { t: [0, 80, 400, 40], inner: [10, 90, 50, 20], f: [500, 40, 100, 100] };
  for (const [id, [x, y, w, h]] of Object.entries(boxes)) {
    const rect = { left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y, toJSON() {} } as DOMRect;
    doc.getElementById(id)!.getBoundingClientRect = () => rect;
  }
  const root = doc.querySelector(".mw-parser-output")!;
  return { doc, root, reading: readPage(root), classifier: createClassifier(RULES) };
};

describe("the element a hit landed on (ADR-021, decision 2)", () => {
  it("maps a text position to the innermost element holding it", () => {
    const { doc, reading } = page();
    const inLink = anchorOfCaret(reading, doc.getElementById("a1")!.firstChild!, 2)!;
    expect(elementOf(reading, inLink)?.id).toBe("a1");
    const inBold = anchorOfCaret(reading, doc.getElementById("b1")!.firstChild!, 1)!;
    expect(elementOf(reading, inBold)?.id).toBe("b1");
    const plain = anchorOfCaret(reading, doc.getElementById("p1")!.firstChild!, 0)!;
    expect(elementOf(reading, plain)?.id).toBe("p1");
    expect(elementOf(reading, { kind: "box", block: plain.block, u: 0.5, v: 0.5 })?.id).toBe("p1");
  });

  it("gives a solid's hit to the outermost solid element over its box", () => {
    const { root, reading, classifier } = page();
    expect(elementHit({ reading, classifier, root, x: 20, y: 80, on: { solid: { x: 0, y: 80, w: 400, h: 40 } } })?.id).toBe("t");
    expect(elementHit({ reading, classifier, root, x: 500, y: 60, on: { solid: { x: 500, y: 40, w: 100, h: 100 } } })?.id).toBe("f");
    expect(elementHit({ reading, classifier, root, x: 0, y: 900, on: { solid: { x: 0, y: 900, w: 10, h: 10 } } })).toBeNull();
  });

  it("gives a solid's hit to the element the scan made it from; a wrapper around one element gives way to it", () => {
    const { doc, root, reading, classifier } = page();
    const hit = (id: string) => elementHit({ reading, classifier, root, x: 0, y: 0, on: { solid: { x: 0, y: 0, w: 10, h: 1 }, owner: doc.getElementById(id) } })?.id;
    expect(hit("f")).toBe("f");
    expect(hit("w1")).toBe("h2"); // the rule under a heading reacts as the heading
    expect(hit("w2")).toBe("h3"); // an edit link beside it doesn't count
    expect(hit("w3")).toBe("w3"); // two paragraphs: the wrapper itself
  });

  it("falls back to the platform's block when no caret is found there", () => {
    const { root, reading, classifier } = page();
    const h = reading.blocks.findIndex((b) => (b.el as Element | undefined)?.id === "h");
    expect(elementHit({ reading, classifier, root, x: 10, y: 0, on: { platform: h } })?.id).toBe("h");
  });
});
