// Targets in reach (Section 5.11): the search over blocks near the wizard, with boxes
// faked (happy-dom lays nothing out). Real layout is checked in Chromium
// (apps/extension/e2e/inspect.spec.ts).
import type { ClassifierRule } from "@webwiz/sim";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createClassifier, gap, readPage, sourceOf, targetsInReach } from "../src/index.js";

const RULES: readonly ClassifierRule[] = [
  { tags: ["a"], kind: "link", material: "rope", geometry: "inline", abilities: [], inspectKey: "link" },
  { tags: ["img"], kind: "image", material: "glass", geometry: "solid", abilities: [], inspectKey: "image" },
  { tags: ["h2"], kind: "heading", material: "stone", geometry: "platform", abilities: [], inspectKey: "heading" },
  { tags: ["p"], kind: "paragraph", material: "paper", geometry: "platform", abilities: [], inspectKey: "paragraph" },
  { tags: ["table"], kind: "table", material: "crate", geometry: "solid", abilities: [], inspectKey: "table" },
  { tags: ["span", "div", "td", "tr", "tbody"], kind: "container", material: "crate", geometry: "none", abilities: [], inspectKey: "container" },
];

const page = () => {
  const doc = new new Window().DOMParser().parseFromString(
    `<!doctype html><body><div class="mw-parser-output">
      <h2 id="h">History</h2>
      <p id="p1">A <a id="a1" href="/wiki/Bread">bread</a> toaster.</p>
      <table id="t"><tbody><tr><td><p id="p2">In a cell.</p></td></tr></tbody></table>
      <p id="far">Far away.</p>
      <img id="img" src="x.jpg">
    </div></body>`,
    "text/html",
  ) as unknown as Document;
  const boxes: Record<string, [number, number, number, number]> = {
    h: [0, 0, 400, 30], p1: [0, 40, 400, 20], a1: [20, 40, 40, 20], t: [0, 80, 400, 40], p2: [10, 90, 100, 20], far: [0, 2000, 400, 20], img: [500, 40, 100, 100],
  };
  for (const [id, [x, y, w, h]] of Object.entries(boxes)) {
    const el = doc.getElementById(id)!;
    const rect = { left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y, toJSON() {} } as DOMRect;
    el.getBoundingClientRect = () => rect;
    el.getClientRects = () => [rect] as unknown as DOMRectList;
  }
  const root = doc.querySelector(".mw-parser-output")!;
  return { doc, root, reading: readPage(root) };
};
/** The image's `source`, as the level gives it for a solid near the wizard. */
const imgSource = (root: Element) => [sourceOf(root.querySelector("#img")!)!];
const blockOf = (reading: ReturnType<typeof readPage>, id: string) => reading.blocks.findIndex((b) => (b.el as Element | undefined)?.id === id);

describe("targets in reach (Section 5.11)", () => {
  it("measures the gap between boxes, 0 when they overlap", () => {
    expect(gap({ x: 0, y: 0, w: 10, h: 10 }, { x: 5, y: 5, w: 10, h: 10 })).toBe(0);
    expect(gap({ x: 0, y: 0, w: 10, h: 10 }, { x: 13, y: 14, w: 1, h: 1 })).toBe(5);
  });

  it("takes the near blocks' elements, the targets inside them and around them, nearest first, smaller first at a tie", () => {
    const { root, reading } = page();
    const found = targetsInReach({
      reading, classifier: createClassifier(RULES), root,
      blockIds: ["h", "p1", "p2"].map((id) => blockOf(reading, id)),
      solidSources: [],
      wizard: { x: 10, y: 30, w: 18, h: 44 },
      reachPx: 96, kinds: ["heading", "paragraph", "link", "table", "image"], max: 10,
    });
    // The heading touches the wizard (distance 0) but is bigger than the link and its paragraph.
    expect(found.map((t) => t.el.id)).toEqual(["a1", "p1", "h", "t", "p2"]);
    expect(found[0]!.distance).toBe(0);
  });

  it("checks the solids the level has near (their elements, by source), keeps to the reach and the cap", () => {
    const { root, reading } = page();
    const q = {
      reading, classifier: createClassifier(RULES), root,
      blockIds: [blockOf(reading, "p1"), blockOf(reading, "far")],
      wizard: { x: 420, y: 40, w: 18, h: 44 },
      reachPx: 96, kinds: ["paragraph", "link", "image"], max: 10,
    };
    // The link is 360 px away: out of reach.
    expect(targetsInReach({ ...q, solidSources: [] }).map((t) => t.el.id)).toEqual(["p1"]);
    expect(targetsInReach({ ...q, solidSources: imgSource(root) }).map((t) => t.el.id)).toEqual(["p1", "img"]);
    expect(targetsInReach({ ...q, solidSources: imgSource(root), max: 1 })).toHaveLength(1);
  });

  it("ranks images first within their preference distance, and ahead of anything else at a tie (ADR-024, decision 6)", () => {
    const { root, reading } = page();
    const q = {
      reading, classifier: createClassifier(RULES), root,
      blockIds: [blockOf(reading, "p1"), blockOf(reading, "h")],
      solidSources: imgSource(root),
      wizard: { x: 420, y: 40, w: 18, h: 44 }, // the paragraph is 20 px away, the image 62 px
      reachPx: 96, kinds: ["heading", "paragraph", "link", "image"], max: 10,
    };
    expect(targetsInReach(q).map((t) => t.el.id)).toEqual(["p1", "h", "img"]);
    expect(targetsInReach({ ...q, prefer: { kinds: ["image"], px: 48 } }).map((t) => t.el.id)).toEqual(["img", "p1", "h"]);
    // Standing on it: the image and a link both touch the wizard; the image wins the tie.
    const on = { ...q, blockIds: [blockOf(reading, "p1")], wizard: { x: 40, y: 0, w: 480, h: 40 } };
    expect(targetsInReach({ ...on, prefer: { kinds: ["image"], px: 48 } }).map((t) => t.el.id)[0]).toBe("img");
    expect(targetsInReach(on).map((t) => t.el.id)[0]).toBe("a1");
    expect(targetsInReach({ ...q, prefer: { kinds: ["image"], px: 48 } })[0]!.distance).toBe(62); // the real gap is kept
  });
});
