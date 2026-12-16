// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { rangesOverlap, sourcesOverlap } from "../lib/source-claims";

describe("source identity", () => {
  it("rejects overlapping graphemes but permits adjacent ranges", () => {
    const p = document.createElement("p");
    const text = document.createTextNode("abcdef");
    p.append(text);
    document.body.append(p);
    const range = (start: number, end: number) => {
      const r = document.createRange();
      r.setStart(text, start); r.setEnd(text, end);
      return r;
    };
    expect(rangesOverlap(range(0, 3), range(2, 4))).toBe(true);
    expect(rangesOverlap(range(0, 3), range(3, 6))).toBe(false);
    expect(sourcesOverlap({ kind: "element", el: p }, { kind: "text", ranges: [range(2, 4)] })).toBe(true);
    p.remove();
  });
});
