import { describe, expect, it } from "vitest";
import { blockRef, blockTable, graphemeStarts, normalize, snapToGrapheme } from "../src/index.js";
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

  it("a name two blocks share isn't stable: it falls to step 2", () => {
    const twice = read(`<h2>Notes</h2><p>a</p><h2>Notes</h2><p>b</p>`);
    const second = twice.filter((b) => b.kind === "heading")[1]!;
    expect(blockTable(twice).resolve(blockRef(second))).toEqual({ index: second.index, confidence: "high", step: 2 });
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

describe("grapheme boundaries, in UTF-16 code units (anchors land on whole characters)", () => {
  it("are every code unit for plain text", () => {
    expect(graphemeStarts("abc")).toEqual([0, 1, 2]);
  });

  it("keep surrogate pairs, combining marks and emoji sequences whole", () => {
    expect(graphemeStarts("a😀b")).toEqual([0, 1, 3]); // 😀 is two code units
    expect(graphemeStarts("e\u0301x")).toEqual([0, 2]); // e + combining acute
    expect(graphemeStarts("\u{1F469}\u200D\u{1F52C}!")).toEqual([0, 5]); // woman scientist: a ZWJ sequence of 5 units
    expect(graphemeStarts("🇯🇵")).toEqual([0]); // a flag: two regional indicators
  });

  it("snap an offset back to the start of the grapheme it's in", () => {
    expect(snapToGrapheme("a😀b", 2)).toBe(1);
    expect(snapToGrapheme("a😀b", 3)).toBe(3);
    expect(snapToGrapheme("e\u0301x", 1)).toBe(0);
    expect(snapToGrapheme("abc", 0)).toBe(0);
    expect(snapToGrapheme("abc", 3)).toBe(3); // the end of the text stays the end
    expect(snapToGrapheme("", 0)).toBe(0);
  });
});
