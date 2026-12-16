// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { readPage } from "@webwiz/adapters";
import { blockRef } from "@webwiz/protocol";
import { materialGlyph } from "../lib/pieces";
import { sourcesOverlap } from "../lib/source-claims";

afterEach(() => {
  vi.restoreAllMocks();
  document.body.replaceChildren();
});

describe("material grapheme ownership", () => {
  it("never splits a combining character even when neighbouring visual bounds overlap", () => {
    const p = document.createElement("p");
    p.append(document.createTextNode("q\u0301x"));
    document.body.append(p);
    // Deliberately use identical visual boxes, as can happen in shaped text.
    vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([new DOMRect(10, 20, 10, 18)] as unknown as DOMRectList);
    const reading = readPage(document.body);
    const block = blockRef(reading.blocks[0]!);
    const anchor = (offset: number) => ({ kind: "text" as const, block, offset });
    expect(materialGlyph(reading, anchor(0), 0, 1)).toBeNull();
    expect(materialGlyph(reading, anchor(1), 1, 2)).toBeNull();
    const a = materialGlyph(reading, anchor(0), 0, 2)!;
    const b = materialGlyph(reading, anchor(2), 2, 3)!;
    expect(a.text).toBe("q\u0301");
    expect(b.text).toBe("x");
    expect(a.box).toEqual(b.box);
    const range = (start: number, end: number) => {
      const r = document.createRange();
      r.setStart(p.firstChild!, start); r.setEnd(p.firstChild!, end);
      return r;
    };
    expect(sourcesOverlap({ kind: "text", ranges: [range(a.word.start, a.word.end)] },
      { kind: "text", ranges: [range(b.word.start, b.word.end)] })).toBe(false);
    expect(p.textContent).toBe("q\u0301x");
  });

  it("refuses a normalized block whose original source mapping is unavailable", () => {
    const p = document.createElement("p");
    p.textContent = "e\u0301x";
    document.body.append(p);
    vi.spyOn(Range.prototype, "getClientRects").mockReturnValue([new DOMRect(10, 20, 10, 18)] as unknown as DOMRectList);
    const reading = readPage(document.body);
    const block = blockRef(reading.blocks[0]!);
    const anchor = { kind: "text" as const, block, offset: 0 };
    expect(reading.blocks[0]!.text).toBe("éx");
    expect(materialGlyph(reading, anchor, 0, 1)).toBeNull();
    expect(p.textContent).toBe("e\u0301x");
  });

  it("leaves active links and protected structures out of this plain-text fracture pass", () => {
    const p = document.createElement("p");
    const a = document.createElement("a");
    a.href = "/wiki/Toaster";
    a.textContent = "Link";
    p.append(a);
    document.body.append(p);
    const reading = readPage(document.body);
    const block = blockRef(reading.blocks[0]!);
    expect(materialGlyph(reading, { kind: "text", block, offset: 0 }, 0, 1)).toBeNull();
  });
});
