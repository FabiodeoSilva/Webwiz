// The exact anchors' DOM plumbing (ADR-020). Their geometry needs real layout, so it's
// checked in Chromium (apps/extension/e2e/anchors.spec.ts); happy-dom lays nothing out.
import { blockRef } from "@webwiz/protocol";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { anchorOfCaret, boxOf, locateAnchor, pointOf, readPage, textBreaks, textPieces } from "../src/index.js";

const page = () => {
  const html = `<!doctype html><html><body><div class="mw-parser-output"><h2>History</h2><p>Some  <b>bold</b> text.</p></div></body></html>`;
  const doc = new new Window().DOMParser().parseFromString(html, "text/html") as unknown as Document;
  return readPage(doc.querySelector(".mw-parser-output") as Element);
};

describe("the rest of the page (ADR-024, decision 6)", () => {
  it("reads everything under body except the article, which has its own reading", () => {
    const html = `<!doctype html><html><body><header><p>Main menu</p></header><div id="c"><div class="mw-parser-output"><p>Article text.</p></div></div><footer><p>Privacy policy</p></footer></body></html>`;
    const doc = new new Window().DOMParser().parseFromString(html, "text/html") as unknown as Document;
    const article = doc.querySelector(".mw-parser-output") as Element;
    expect(readPage(doc.body, article).blocks.map((b) => b.text)).toEqual(["Main menu", "Privacy policy"]);
    expect(readPage(article).blocks.map((b) => b.text)).toEqual(["Article text."]);
  });
});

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

  it("give a word's pieces of text, one per text node it falls in (ADR-023 highlights)", () => {
    const r = page();
    const p = r.blocks[1]!; // "Some bold text."
    const at = { kind: "text" as const, block: blockRef(p), offset: 0 };
    const text = (x: { node: Text; start: number; end: number }) => (x.node.nodeValue ?? "").slice(x.start, x.end);
    expect(textPieces(r, at, 5, 9).map(text)).toEqual(["bold"]);
    expect(textPieces(r, at, 0, 4).map(text)).toEqual(["Some"]);
    // Across text nodes: "Some bold" spans the paragraph's first node (collapsed spaces included) and the bold one.
    expect(textPieces(r, at, 0, 9).map(text)).toEqual(["Some  ", "bold"]);
    expect(textPieces(r, at, 4, 4)).toEqual([]);
  });

  it("find nothing for a block that's lost in this reading", () => {
    const r = page();
    const lost = { kind: "text" as const, block: { ...blockRef(r.blocks[1]!), fp: 1, occ: 0 }, offset: 0 };
    expect(boxOf(r, lost)).toBeNull();
    expect(pointOf(r, lost)).toBeNull();
  });

  // Fake geometry (happy-dom lays nothing out): every raw character is 10 px wide at
  // x = its offset × 10 in its text node, the second space of a run collapsed (0 px).
  const withBoxes = (html: string, url?: string) => {
    const doc = new new Window(url ? { url } : {}).DOMParser().parseFromString(`<!doctype html><html><body><div class="mw-parser-output">${html}</div></body></html>`, "text/html") as unknown as Document;
    const range = doc.createRange();
    Object.getPrototypeOf(range).getClientRects = function (this: Range) {
      // happy-dom's setEnd moves the start too: read the character before the end
      // (these ranges are one character long).
      const node = this.endContainer;
      const k = this.endOffset - 1;
      const text = node.nodeValue ?? "";
      const collapsed = /\s/.test(text[k] ?? "") && /\s/.test(text[k - 1] ?? "");
      return [{ left: k * 10, right: k * 10 + (collapsed ? 0 : 10), top: 0, bottom: 16, width: collapsed ? 0 : 10, height: 16, x: k * 10, y: 0 }];
    };
    return readPage(doc.querySelector(".mw-parser-output") as Element);
  };
  const text = (r: ReturnType<typeof readPage>, offset: number) => ({ kind: "text" as const, block: blockRef(r.blocks[0]!), offset });

  it("put a space on the raw space that's drawn: the first of its run, not the collapsed ones", () => {
    const r = withBoxes(`<p>Some  <b>bold</b></p>`);
    expect(r.blocks[0]!.text).toBe("Some bold");
    expect(boxOf(r, text(r, 4))).toMatchObject({ x: 40, w: 10 });
    const br = withBoxes(`<p>foo <br>bar</p>`);
    expect(br.blocks[0]!.text).toBe("foo bar");
    expect(boxOf(br, text(br, 3))).toMatchObject({ x: 30, w: 10 });
  });

  it("put the end of the text after its last character, as a caret there", () => {
    const r = withBoxes(`<p>abc</p>`);
    expect(boxOf(r, text(r, 2))).toMatchObject({ x: 20, w: 10 });
    expect(boxOf(r, text(r, 3))).toMatchObject({ x: 30, w: 0 });
  });

  it("follow the quote when the text changed since the anchor was made (S11's steps 3 to 5)", () => {
    // Made on one revision: "z" of "Lazy fox" at offset 2.
    const before = withBoxes(`<h2>Animals</h2><p>Lazy dogs and a fox jump.</p>`);
    const made = { kind: "text" as const, block: blockRef(before.blocks[1]!), offset: 2 };
    // The next revision put words before it: the quote now starts at 4.
    const after = withBoxes(`<h2>Animals</h2><p>The Lazy dogs and a fox jump!</p>`);
    expect(after.table.resolve(made.block)).toMatchObject({ index: 1, confidence: "medium" });
    expect(boxOf(after, made)).toMatchObject({ x: 60, w: 10 }); // "z", 4 + 2 units in
    // Week 5, ruling 1: an offset relocate moved is at most medium.
    expect(locateAnchor(after, made)).toMatchObject({ confidence: "medium", relocated: true });
    expect(locateAnchor(before, made)).toMatchObject({ confidence: "high", relocated: false });
  });

  it("cap a relocated offset at medium even when a stable name finds the block (ruling 1)", () => {
    const before = withBoxes(`<h2>Animals</h2><p>Lazy dogs and a fox jump.</p>`);
    const made = { kind: "text" as const, block: { ...blockRef(before.blocks[1]!), key: "infobox:Animals" }, offset: 2 };
    const after = withBoxes(`<h2>Animals</h2><p>The Lazy dogs and a fox jump!</p>`);
    // Step 1 finds the block by its name at high; its text changed, so the offset is medium.
    const named = { ...after, table: { ...after.table, resolve: () => ({ index: 1, confidence: "high" as const, step: 1 as const }) } };
    expect(locateAnchor(named, made)).toMatchObject({ confidence: "medium", relocated: true });
  });

  it("resolve at most medium on an edition without goldens (ADR-024, decision 7)", () => {
    const html = `<h2>Tiere</h2><p>Faule Hunde und ein Fuchs.</p>`;
    const de = withBoxes(html, "https://de.wikipedia.org/wiki/Tiere");
    const made = { kind: "text" as const, block: blockRef(de.blocks[1]!), offset: 2 };
    expect(de.table.resolve(made.block)).toMatchObject({ confidence: "high" });
    expect(locateAnchor(de, made)).toMatchObject({ confidence: "medium", relocated: false });
    expect(locateAnchor(withBoxes(html, "https://en.wikipedia.org/wiki/Animals"), made)).toMatchObject({ confidence: "high" });
  });
});

describe("textBreaks", () => {
  it("lists where each text node of a block starts", () => {
    const html = `<!doctype html><html><body><div class="mw-parser-output"><p>x <span>🏼</span> y</p></div></body></html>`;
    const doc = new new Window().DOMParser().parseFromString(html, "text/html") as unknown as Document;
    const r = readPage(doc.querySelector(".mw-parser-output") as Element);
    const block = r.blocks.find((b) => b.text === "x 🏼 y")!;
    expect(textBreaks(block)).toEqual([2, 4]);
  });
});
