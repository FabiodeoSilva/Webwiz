// Structural paths (ADR-024, decision 6), checked by construction (H2): a chain of child
// steps from the one `body` names exactly one element, so no query over the document is
// needed; a second `body` element anywhere makes every path ambiguous, so none is given.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { elementAtPath, structuralPath } from "../src/index.js";

const page = () => {
  const win = new Window();
  const html = "<!doctype html><body><header><p>a</p></header><main><section><p>b</p><p>c</p><figure><img alt='x'></figure></section></main><footer>z</footer></body>";
  return new win.DOMParser().parseFromString(html, "text/html") as unknown as Document;
};

describe("structuralPath", () => {
  it("names every element under body by its child positions, and the path finds it again", () => {
    const doc = page();
    for (const el of doc.body.querySelectorAll("*")) {
      const path = structuralPath(doc, el)!;
      expect(path).toMatch(/^body( > \*:nth-child\(\d+\))+$/);
      expect(doc.querySelectorAll(path)).toHaveLength(1);
      expect(elementAtPath(doc, path)).toBe(el);
    }
    expect(structuralPath(doc, doc.querySelector("img")!)).toBe("body > *:nth-child(2) > *:nth-child(1) > *:nth-child(3) > *:nth-child(1)");
  });

  it("gives none for body, for anything outside it, past 64 levels, or with a second body element in the document", () => {
    const doc = page();
    expect(structuralPath(doc, doc.body)).toBeNull();
    expect(structuralPath(doc, doc.documentElement)).toBeNull();
    expect(structuralPath(doc, doc.createElement("p"))).toBeNull();
    let deep: Element = doc.querySelector("footer")!;
    for (let i = 0; i < 70; i++) deep = deep.appendChild(doc.createElement("span"));
    expect(structuralPath(doc, deep)).toBeNull();
    const img = doc.querySelector("img")!;
    doc.querySelector("main")!.append(doc.createElement("body"));
    expect(structuralPath(doc, img)).toBeNull();
  });
});
