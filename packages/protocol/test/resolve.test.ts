import { describe, expect, it } from "vitest";
import {
  CONTEXT_UTF16_UNITS,
  NORM_VERSION,
  anchorContext,
  blockRef,
  blockTable,
  codePointStart,
  fuzzyFind,
  normalize,
  quoteSimilarity,
  relocate,
  resolveOffset,
  savedSource,
} from "../src/index.js";
import { contentTree } from "./support/html.js";

// ADR-001's backup ladder (ADR-020), steps 1 to 6; S11's revision test measures it on real edits.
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
    const found = table.resolve({ ...blockRef(copy), quote: "Something else" });
    expect(found.confidence).not.toBe("high"); // later steps may still place it, never at high confidence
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

  it("step 6: nothing to go on is lost", () => {
    const nowhere = blockTable(read(`<p>Lead.</p>`));
    expect(nowhere.resolve({ ...blockRef(blocks[0]!), fp: 42, occ: 0, sec: 7, quote: "Nothing like it at all" })).toEqual({ index: null, confidence: "lost", step: 6 });
  });

  it("resolves the same block in another reading of the same page (another engine, another layout)", () => {
    const again = blockTable(read(doc));
    for (const b of blocks) expect(again.resolve(blockRef(b)).index).toBe(b.index);
  });
});

describe("after an edit: steps 3 to 5 (ADR-001 ladder)", () => {
  const before = read(`
    <p>Lead paragraph.</p>
    <h2>History</h2>
    <p>The first toasters were made of iron.</p>
    <p>Electric toasters came in 1893 from Crompton.</p>
    <p>Pop-up toasters followed in 1919.</p>
    <h2>Uses</h2>
    <p>Bread is toasted for breakfast.</p>`);
  const ref = (text: string) => blockRef(before.find((b) => b.text === text)!);

  it("step 3: the same section and place, starting much the same, is medium", () => {
    const after = read(`
      <p>Lead paragraph.</p>
      <h2>History</h2>
      <p>The first toasters were made of cast iron.</p>
      <p>Electric toasters came in 1893 from Crompton and Company.</p>
      <p>Pop-up toasters followed in 1919.</p>
      <h2>Uses</h2>
      <p>Bread is toasted for breakfast.</p>`);
    const target = after.find((b) => b.text.startsWith("Electric"))!;
    expect(blockTable(after).resolve(ref("Electric toasters came in 1893 from Crompton."))).toEqual({ index: target.index, confidence: "medium", step: 3 });
  });

  it("step 4: the quote found elsewhere in the section is medium, on another section low", () => {
    const moved = read(`
      <p>Lead paragraph.</p>
      <h2>History</h2>
      <p>New first paragraph.</p>
      <p>Another one.</p>
      <p>And another.</p>
      <p>A fourth.</p>
      <p>A fifth one here.</p>
      <p>A sixth.</p>
      <p>A seventh.</p>
      <p>As noted, Pop-up toasters followed in 1919, by Strite.</p>
      <h2>Uses</h2>
      <p>Bread is toasted for breakfast.</p>`);
    const inSection = moved.find((b) => b.text.startsWith("As noted"))!;
    expect(blockTable(moved).resolve(ref("Pop-up toasters followed in 1919."))).toEqual({ index: inSection.index, confidence: "medium", step: 4 });
    const elsewhere = read(`
      <p>Lead paragraph.</p>
      <h2>Background</h2>
      <p>As noted, Pop-up toasters followed in 1919, by Strite.</p>`);
    const found = elsewhere.find((b) => b.text.startsWith("As noted"))!;
    expect(blockTable(elsewhere).resolve(ref("Pop-up toasters followed in 1919."))).toEqual({ index: found.index, confidence: "low", step: 4 });
  });

  it("step 4, fuzzy: a quote with a small edit is low; a tie is no answer", () => {
    const edited = read(`<p>Lead.</p><h2>Other</h2><p>Earlier, Pop-up toasters folowed in 1919.</p>`);
    const found = edited.find((b) => b.text.startsWith("Earlier"))!;
    expect(blockTable(edited).resolve(ref("Pop-up toasters followed in 1919."))).toEqual({ index: found.index, confidence: "low", step: 4 });
    const tie = read(`<p>Lead.</p><h2>Other</h2><p>Pop-up toasters folowed in 1919.</p><p>Pop-up toasters fallowed in 1919.</p>`);
    expect(blockTable(tie).resolve(ref("Pop-up toasters followed in 1919.")).step).not.toBe(4);
  });

  it("a deleted figure (no text, an empty quote) never lands on a paragraph near it", () => {
    const withFigure = read(`<p>Lead.</p><h2>History</h2><p>Alpha beta gamma.</p><figure typeof="mw:File"><a href="./File:A.jpg"><img src="a.jpg"></a></figure><p>Delta epsilon.</p>`);
    const figure = withFigure.find((b) => b.kind === "figure")!;
    const without = read(`<p>Lead.</p><h2>History</h2><p>Alpha beta gamma.</p><p>Delta epsilon.</p>`);
    const heading = without.find((b) => b.kind === "heading")!;
    expect(blockTable(without).resolve(blockRef(figure))).toEqual({ index: heading.index, confidence: "low", step: 5 });
  });

  it("step 5: the section's heading alone is low", () => {
    const rewritten = read(`
      <p>Lead paragraph.</p>
      <h2>History</h2>
      <p>Something entirely different now.</p>`);
    const heading = rewritten.find((b) => b.kind === "heading")!;
    expect(blockTable(rewritten).resolve(ref("Pop-up toasters followed in 1919."))).toEqual({ index: heading.index, confidence: "low", step: 5 });
  });
});

describe("quote helpers", () => {
  it("quote similarity is 1 − edits / length", () => {
    expect(quoteSimilarity("abcd", "abcd")).toBe(1);
    expect(quoteSimilarity("abcd", "abce")).toBe(0.75);
    expect(quoteSimilarity("", "")).toBe(1);
  });

  it("fuzzy find gives the fewest edits to any substring, and where it starts", () => {
    expect(fuzzyFind("toaster", "a toaster here")).toEqual({ edits: 0, at: 2 });
    expect(fuzzyFind("toaster", "a toastr here")).toEqual({ edits: 1, at: 2 });
  });
});

describe("relocating an offset in the block found", () => {
  const ref = blockRef(read(`<p>Pop-up toasters followed in 1919.</p>`)[0]!);
  it("keeps it in unchanged text", () => {
    expect(relocate(ref, 7, "Pop-up toasters followed in 1919.")).toBe(7);
  });
  it("moves it by an insertion before the quote", () => {
    expect(relocate(ref, 7, "As noted, Pop-up toasters followed in 1919.")).toBe(17);
  });
  it("moves it by where step 4 finds the quote approximately", () => {
    expect(relocate(ref, 7, "Earlier, Pop-up toasters folowed in 1919.")).toBe(16);
  });
  it("keeps it within the text, on a code point", () => {
    expect(relocate(ref, 30, "Short 😀")).toBe(8); // the end
    expect(relocate(ref, 2, "x😀y")).toBe(1); // never between a surrogate pair's halves
  });
});

describe("an offset's confidence (week 5, ruling 1)", () => {
  const text = "Pop-up toasters followed in 1919.";
  const ref = blockRef(read(`<p>${text}</p>`)[0]!);
  it("keeps the block's confidence in unchanged text", () => {
    expect(resolveOffset(ref, 7, text, "high")).toEqual({ offset: 7, confidence: "high", relocated: false });
  });
  it("is at most medium once relocate had to move it, even on a block found at high", () => {
    expect(resolveOffset(ref, 7, "As noted, " + text, "high")).toEqual({ offset: 17, confidence: "medium", relocated: true });
    expect(resolveOffset(ref, 7, text.replace("1919", "1920"), "high")).toMatchObject({ offset: 7, confidence: "medium", relocated: true });
  });
  it("never raises a lower confidence", () => {
    expect(resolveOffset(ref, 7, "As noted, " + text, "medium").confidence).toBe("medium");
    expect(resolveOffset(ref, 7, "As noted, " + text, "low").confidence).toBe("low");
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

// M1 PR G: what a saved anchor carries, and how the resolver uses it (ADR-020, consequences).
describe("saved anchors: copies, context and normVersion (M1 PR G)", () => {
  const twins = `
    <p>Lead.</p>
    <h2>History</h2>
    <p>Same text, twice over in this article.</p>
    <p>Between them.</p>
    <p>Same text, twice over in this article.</p>
    <h2>Uses</h2>
    <p>Bread.</p>`;
  const PAGE = { lang: "en", pageId: 7, rev: 100 };
  const sourceOf = (blocks: ReturnType<typeof read>, b: (typeof blocks)[number], offset = 0) =>
    savedSource(PAGE, { kind: "text", block: blockRef(b), offset }, b, blockTable(blocks));

  it("saves copies on every ref (1 included), the revision, normVersion and the context", () => {
    const blocks = read(twins);
    const [first] = blocks.filter((b) => b.text.startsWith("Same text"));
    const source = sourceOf(blocks, first!, 5);
    expect(source).toMatchObject({ ...PAGE, normVersion: NORM_VERSION, context: { before: "Same ", after: "text, twice over" } });
    expect(source.anchor.block.copies).toBe(2);
    expect(sourceOf(blocks, blocks.find((b) => b.text === "Bread.")!).anchor.block.copies).toBe(1);
    // Box anchors have no spot inside text, so no context.
    const box = savedSource(PAGE, { kind: "box", block: blockRef(first!), u: 0.5, v: 0.5 }, first!, blockTable(blocks));
    expect(box.context).toBeUndefined();
    expect(box.anchor.block.copies).toBe(2);
  });

  it("deleting the first of two identical paragraphs never resolves high to the survivor", () => {
    const blocks = read(twins);
    const [first, second] = blocks.filter((b) => b.text.startsWith("Same text"));
    const saved = sourceOf(blocks, first!).anchor.block;
    const after = read(twins.replace("<p>Same text, twice over in this article.</p>", ""));
    const found = blockTable(after).resolve(saved);
    expect(found.confidence).not.toBe("high");
    expect(found).toMatchObject({ confidence: "medium", step: 2 });
    // The second one's anchor isn't harmed: the survivor is it, at medium (the copies changed).
    const savedSecond = sourceOf(blocks, second!).anchor.block;
    expect(blockTable(after).resolve(savedSecond)).toMatchObject({ confidence: "medium", step: 2 });
  });

  it("stays high while the page still has that many copies", () => {
    const blocks = read(twins);
    const table = blockTable(read(twins));
    for (const b of blocks) {
      const saved = sourceOf(blocks, b).anchor.block;
      expect(table.resolve(saved)).toMatchObject({ index: b.index, confidence: "high" });
    }
  });

  it("a copy added since the save drops to medium, choosing by section, then position", () => {
    const one = read(`<h2>A</h2><p>Unique words here.</p><h2>B</h2><p>Other.</p><p>Unique words here.</p>`);
    // Saved on B's copy (occ 1, ord 2); then A's copy is deleted and two are added in B after it.
    const saved = sourceOf(one, one.filter((b) => b.text === "Unique words here.")[1]!).anchor.block;
    const later = read(`<h2>A</h2><p>Lead.</p><h2>B</h2><p>Other.</p><p>Unique words here.</p><p>Unique words here.</p><p>Unique words here.</p>`);
    const found = blockTable(later).resolve(saved);
    const inB = later.filter((b) => b.text === "Unique words here.");
    // Copy number 1 is now B's second; section and position pick B's first (ord 2), where it was.
    expect(found).toEqual({ index: inB[0]!.index, confidence: "medium", step: 2 });
  });

  it("a ref made and resolved in one reading (no copies) keeps step 2 high", () => {
    const blocks = read(twins);
    const table = blockTable(blocks);
    for (const b of blocks) expect(table.resolve(blockRef(b)).confidence).toBe("high");
  });

  it("takes about 16 code units of context on each side, never splitting a surrogate pair", () => {
    const text = "0123456789abcdefghijKLMNOPQRSTUVWXYZ";
    expect(CONTEXT_UTF16_UNITS).toBe(16);
    expect(anchorContext(text, 20)).toEqual({ before: "456789abcdefghij", after: "KLMNOPQRSTUVWXYZ" });
    expect(anchorContext(text, 3)).toEqual({ before: "012", after: "3456789abcdefghi" });
    expect(anchorContext(text, 36)).toEqual({ before: "KLMNOPQRSTUVWXYZ", after: "" });
    // 16 units back lands inside a pair: the context starts after it, one unit short.
    expect(anchorContext("😀abcdefghijklmnopq", 17)).toEqual({ before: "abcdefghijklmno", after: "pq" });
    // 16 units on lands inside a pair: the context ends before it.
    expect(anchorContext("abcdefghijklmnopq😀", 2)).toEqual({ before: "ab", after: "cdefghijklmnopq" });
  });

  it("relocate searches the context first: an edit inside the block before the spot no longer moves it", () => {
    const before = "Toasters brown bread with heat. They came to kitchens in 1919 with springs.";
    const offset = before.indexOf("springs");
    const ref = blockRef({ ...read("<p>x</p>")[0]!, text: before });
    const context = anchorContext(before, offset);
    const edited = before.replace("came to kitchens", "were sold to many kitchens");
    expect(edited.slice(relocate(ref, offset, edited, context))).toBe("springs.");
    expect(edited.slice(relocate(ref, offset, edited))).not.toBe("springs."); // the quote alone can't see that edit
    // And the offset keeps the block's confidence, since the context fixed it exactly once.
    expect(resolveOffset(ref, offset, edited, "high", context)).toEqual({ offset: edited.indexOf("springs"), confidence: "high", relocated: true });
  });

  it("context found nowhere, or more than once, is no proof: medium at most", () => {
    const before = "Toasters brown bread with heat. They came to kitchens in 1919 with springs.";
    const offset = before.indexOf("1919");
    const ref = blockRef({ ...read("<p>x</p>")[0]!, text: before });
    const context = anchorContext(before, offset);
    const rewritten = before.replace("came to kitchens in 1919 with", "arrived later, in 1920, using");
    expect(resolveOffset(ref, offset, rewritten, "high", context).confidence).toBe("medium");
    const doubled = `${before} ${before.slice(before.indexOf("They"))}`.replace("Toasters", "Toasters!");
    expect(resolveOffset(ref, offset, doubled, "high", context).confidence).toBe("medium");
  });
});
