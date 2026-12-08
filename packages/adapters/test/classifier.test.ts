// The classifier's rules and word boundaries. What a grab lifts at a point needs
// real layout, so liftableAt is checked in Chromium (apps/extension/e2e/classifier.spec.ts).
import type { ClassifierRule } from "@webwiz/sim";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createClassifier, wordAround } from "../src/index.js";

// content's rules, as the game passes them in (adapters can't import content).
const CLASSIFIER_RULES: readonly ClassifierRule[] = [
  { tags: ["a"], kind: "link", material: "rope", geometry: "inline", abilities: ["liftable"], lift: "element", inspectKey: "link" },
  { tags: ["img"], kind: "image", material: "glass", geometry: "solid", abilities: ["liftable"], lift: "element", inspectKey: "image" },
  { tags: ["h2", "h3", "h4", "h5", "h6"], kind: "heading", material: "stone", geometry: "platform", abilities: ["liftable"], lift: "element", inspectKey: "heading" },
  { tags: ["p", "dd"], kind: "paragraph", material: "paper", geometry: "platform", abilities: ["liftable"], lift: "word", inspectKey: "paragraph" },
];

const doc = () =>
  new new Window().DOMParser().parseFromString(
    `<!doctype html><body><div class="mw-parser-output"><div class="mw-heading"><h2>History</h2></div><p>A <a href="/wiki/Bread">bread</a> <b>toaster</b>.</p><figure><img src="x.jpg"></figure><table><tr><td>cell</td></tr></table></div></body>`,
    "text/html",
  ) as unknown as Document;

describe("element classifier (Section 5.4.1)", () => {
  it("profiles headings, images, links and paragraphs from content's rules; the rest is an unliftable crate", () => {
    const d = doc();
    const c = createClassifier(CLASSIFIER_RULES);
    const kind = (sel: string) => {
      const p = c.profileOf(d.querySelector(sel)!);
      return [p.kind, p.material, p.abilities.includes("liftable"), p.lift ?? null];
    };
    expect(kind("h2")).toEqual(["heading", "stone", true, "element"]);
    expect(kind("img")).toEqual(["image", "glass", true, "element"]);
    expect(kind("a")).toEqual(["link", "rope", true, "element"]);
    expect(kind("p")).toEqual(["paragraph", "paper", true, "word"]);
    expect(kind("td")).toEqual(["unknown", "crate", false, null]);
    expect(kind("div.mw-heading")).toEqual(["unknown", "crate", false, null]);
  });

  it("classifies an element once, then answers from the cache", () => {
    const d = doc();
    const c = createClassifier(CLASSIFIER_RULES);
    const h2 = d.querySelector("h2")!;
    expect(c.profileOf(h2)).toBe(c.profileOf(h2));
  });

  it("takes the first rule that names a tag", () => {
    const c = createClassifier([
      { tags: ["a"], kind: "first", material: "rope", geometry: "inline", abilities: [], inspectKey: "a" },
      { tags: ["a"], kind: "second", material: "rope", geometry: "inline", abilities: [], inspectKey: "b" },
    ]);
    expect(c.profileOf(doc().querySelector("a")!).kind).toBe("first");
  });

  it("matches classes and roles before a later tag rule, and tagless rules on any tag", () => {
    const d = new new Window().DOMParser().parseFromString(
      `<!doctype html><body><table class="wikitable infobox"><tr><td>x</td></tr></table><table id="t"></table><div role="note">n</div><span class="mw-editsection">e</span><sup class="reference">1</sup><sup id="s">2</sup></body>`,
      "text/html",
    ) as unknown as Document;
    const c = createClassifier([
      { classes: ["mw-editsection"], kind: "interface", material: "crate", geometry: "none", abilities: [], inspectKey: "interface" },
      { tags: ["sup"], classes: ["reference"], kind: "citation", material: "crate", geometry: "inline", abilities: [], inspectKey: "citation" },
      { tags: ["table"], classes: ["infobox"], kind: "infobox", material: "crate", geometry: "solid", abilities: [], inspectKey: "infobox" },
      { roles: ["note"], kind: "note", material: "paper", geometry: "platform", abilities: [], inspectKey: "note" },
      { tags: ["table"], kind: "table", material: "crate", geometry: "solid", abilities: [], inspectKey: "table" },
      { tags: ["sup", "span"], kind: "text", material: "paper", geometry: "inline", abilities: [], inspectKey: "text" },
    ]);
    const kind = (sel: string) => c.profileOf(d.querySelector(sel)!).kind;
    expect(kind("table.infobox")).toBe("infobox");
    expect(kind("#t")).toBe("table");
    expect(kind("div")).toBe("note");
    expect(kind("span")).toBe("interface");
    expect(kind("sup.reference")).toBe("citation");
    expect(kind("#s")).toBe("text");
    expect(kind("td")).toBe("unknown");
  });
});

describe("wordAround", () => {
  const text = "The toaster’s heating element, c. 1920s.";
  it.each([
    [0, "The"],
    [5, "toaster’s"],
    [14, "heating"],
    [34, "1920s"],
  ])("finds the word at offset %i", (offset, word) => {
    const w = wordAround(text, offset)!;
    expect(text.slice(w.start, w.end)).toBe(word);
  });

  it.each([3, 29, 30, 39])("finds none on a space or punctuation (offset %i)", (offset) => {
    expect(wordAround(text, offset)).toBeNull();
  });
});
