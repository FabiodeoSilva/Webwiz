// The exact anchors' DOM plumbing (ADR-020). Their geometry needs real layout, so it's
// checked in Chromium (apps/extension/e2e/anchors.spec.ts); happy-dom lays nothing out.
import { blockRef } from "@webwiz/protocol";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { anchorOfCaret, boxOf, pointOf, readPage } from "../src/index.js";

const page = () => {
  const html = `<!doctype html><html><body><div class="mw-parser-output"><h2>History</h2><p>Some  <b>bold</b> text.</p></div></body></html>`;
  const doc = new new Window().DOMParser().parseFromString(html, "text/html") as unknown as Document;
  return readPage(doc.querySelector(".mw-parser-output") as Element);
};

describe("exact anchors", () => {
  it("read the article into blocks mapped to the live DOM", () => {
    const r = page();
    expect(r.blocks.map((b) => b.text)).toEqual(["History", "Some bold text."]);
    expect(r.table.size).toBe(2);
  });

  it("map a caret in a text node to the normalized offset, collapsed spaces included", () => {
    const r = page();
    const p = r.blocks[1]!;
    const bold = (p.el as Element).querySelector("b")!.firstChild!;
    expect(anchorOfCaret(r, bold, 0)).toEqual({ kind: "text", block: blockRef(p), offset: 5 });
    expect(anchorOfCaret(r, (p.el as Element).firstChild!, 6)).toEqual({ kind: "text", block: blockRef(p), offset: 5 }); // the second, collapsed space
    expect(anchorOfCaret(r, r.doc.body, 0)).toBeNull(); // not article text
  });

  it("find nothing for a block that's lost in this reading", () => {
    const r = page();
    const lost = { kind: "text" as const, block: { ...blockRef(r.blocks[1]!), fp: 1, occ: 0 }, offset: 0 };
    expect(boxOf(r, lost)).toBeNull();
    expect(pointOf(r, lost)).toBeNull();
  });
});
