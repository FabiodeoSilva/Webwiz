import { describe, expect, it } from "vitest";
import { blockRef, blockTable, codePointStart, normalize } from "../src/index.js";
import { contentTree } from "./support/html.js";

// ADR-001's backup ladder (ADR-020): steps 1, 2 and 6 now; 3–5 with S11's revision test.
const page = (body: string) => `<!doctype html><html><body><div class="mw-parser-output">${body}</div></body></html>`;
const read = (body: string) => normalize(contentTree(page(body)));

describe("resolving a BlockRef in this reading of the page (ADR-001 ladder)", () => {
  const doc = `
    <p>Lead.</p>
    <h2>History</h2>
    <p>Same text.</p>
    <figure><a href="/wiki/File:Toaster.jpg"><img></a><figcaption>A toaster.</figcaption></figure>
    <p>Same text.</p>
    <h2>Uses</h2>
    <p>Bread.</p>`;
  const blocks = read(doc);
  const table = blockTable(blocks);

  it("finds every block of the same reading at high confidence, never by block number", () => {
    for (const b of blocks) expect(table.resolve(blockRef(b))).toMatchObject({ index: b.index, confidence: "high" });
  });

  it("step 1: a unique stable name wins, even when the text changed", () => {
    const figure = blocks.find((b) => b.kind === "figure")!;
    const ref = { ...blockRef(figure), fp: 123, occ: 0 };
    expect(table.resolve(ref)).toEqual({ index: figure.index, confidence: "high", step: 1 });
  });

  it("step 2: the exact text hash and copy number tell identical paragraphs apart", () => {
    const copies = blocks.filter((b) => b.text === "Same text.");
    expect(copies.map((b) => table.resolve(blockRef(b)))).toEqual([
      { index: copies[0]!.index, confidence: "high", step: 2 },
      { index: copies[1]!.index, confidence: "high", step: 2 },
    ]);
  });

  it("step 2 needs the quote too: a matching hash alone isn't proof", () => {
    const copy = blocks.find((b) => b.text === "Bread.")!;
    expect(table.resolve({ ...blockRef(copy), quote: "Something else" })).toEqual({ index: null, confidence: "lost", step: 6 });
  });

  it("a name two blocks share isn't stable: it falls to step 2", () => {
    const twice = read(`<h2>Notes</h2><p>a</p><h2>Notes</h2><p>b</p>`);
    const second = twice.filter((b) => b.kind === "heading")[1]!;
    expect(blockTable(twice).resolve(blockRef(second))).toEqual({ index: second.index, confidence: "high", step: 2 });
  });

  it("never trusts a name the blocks it's given share (normalization leaves such names off, too)", () => {
    const shared = blockTable([
      { index: 0, text: "a", occ: 0, key: "heading:Notes" },
      { index: 1, text: "b", occ: 0, key: "heading:Notes" },
    ]);
    const ref = { ...blockRef({ ...blocks[0]!, text: "b", occ: 0 }), key: "heading:Notes" };
    expect(shared.resolve(ref)).toEqual({ index: 1, confidence: "high", step: 2 });
  });

  it("step 6: anything else is lost until steps 3–5 land (S11's revision test)", () => {
    const gone = { ...blockRef(blocks[0]!), fp: 42, occ: 0 };
    expect(table.resolve(gone)).toEqual({ index: null, confidence: "lost", step: 6 });
    expect(table.resolve({ ...blockRef(blocks[2]!), occ: 9 })).toEqual({ index: null, confidence: "lost", step: 6 });
  });

  it("resolves the same block in another reading of the same page (another engine, another layout)", () => {
    const again = blockTable(read(doc));
    for (const b of blocks) expect(again.resolve(blockRef(b)).index).toBe(b.index);
  });
});

describe("code point boundaries, the protocol's only boundary rule", () => {
  it("never splits a surrogate pair", () => {
    expect(codePointStart("a😀b", 2)).toBe(1); // inside 😀: back to its first half
    expect(codePointStart("a😀b", 1)).toBe(1);
    expect(codePointStart("a😀b", 3)).toBe(3);
  });

  it("leaves everything else alone, combining marks included (grapheme snapping is the adapter's, at creation)", () => {
    expect(codePointStart("e\u0301x", 1)).toBe(1);
    expect(codePointStart("abc", 0)).toBe(0);
    expect(codePointStart("abc", 3)).toBe(3);
    expect(codePointStart("abc", 9)).toBe(3);
    expect(codePointStart("", 0)).toBe(0);
  });
});
