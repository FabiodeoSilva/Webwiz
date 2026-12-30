// R4 (external review 2026-12-30, finding 9): source numbers (B2-05) keep a weak
// reference to their element. A full scan prunes the references to elements that are
// gone (collected, or out of the document), and teardown resets both maps. An element
// that comes back keeps its number and is found again.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { elementOfSource, pruneSources, resetSources, sourceCount, sourceOf } from "../src/index.js";

const page = () => {
  const doc = new new Window().DOMParser().parseFromString(`<!doctype html><body><p id="a">A</p><p id="b">B</p></body>`, "text/html") as unknown as Document;
  return { doc, a: doc.getElementById("a")!, b: doc.getElementById("b")! };
};

describe("source references (R4)", () => {
  it("control: live elements stay after a prune", () => {
    resetSources();
    const { a, b } = page();
    const ids = [sourceOf(a)!, sourceOf(b)!];
    expect(pruneSources()).toBe(0);
    expect(sourceCount()).toBe(2);
    expect(ids.map((id) => elementOfSource(id))).toEqual([a, b]);
  });
  it("a prune drops the reference to an element taken out of the page; it comes back with its number", () => {
    resetSources();
    const { doc, a, b } = page();
    const idA = sourceOf(a)!;
    sourceOf(b);
    a.remove();
    expect(pruneSources()).toBe(1);
    expect(sourceCount()).toBe(1);
    expect(elementOfSource(idA)).toBeUndefined();
    doc.body.append(a); // the page put it back
    expect(sourceOf(a)).toBe(idA);
    expect(elementOfSource(idA)).toBe(a);
  });
  it("teardown resets both maps: numbers start again, and an old element gets a new one", () => {
    resetSources();
    const { a } = page();
    const before = sourceOf(a)!;
    resetSources();
    expect(sourceCount()).toBe(0);
    expect(elementOfSource(before)).toBeUndefined();
    const { b } = page();
    expect(sourceOf(b)).toBe(1);
    expect(sourceOf(a)).toBe(2); // the WeakMap was reset too: a is new to this game
  });
});
