// P2 A3, one geometry query: the static index of the reading's blocks. `near` answers what a
// look at every block's box would, and reads only the blocks in the bands it asks.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { blockExtents, readPage, type Reading } from "../src/index.js";

const N = 400;
const tallPage = () => {
  const html = `<!doctype html><html><body><div class="mw-parser-output">${Array.from({ length: N }, (_, i) => `<p id="p${i}">Paragraph ${i}.</p>`).join("")}</div></body></html>`;
  const doc = new new Window().DOMParser().parseFromString(html, "text/html") as unknown as Document;
  const reading = readPage(doc.querySelector(".mw-parser-output") as Element);
  // Laid out: block i at 30·i px, some taller (a block can span bands), one never laid out.
  reading.blocks.forEach((b, i) => {
    const top = 30 * i, h = i % 37 === 0 ? 700 : 20;
    (b.el as Element).getBoundingClientRect = () => (i === 5 ? { top: 0, bottom: 0, left: 0, right: 0, width: 0, height: 0 } : { top, bottom: top + h, left: 0, right: 600, width: 600, height: h }) as DOMRect;
  });
  return reading;
};

describe("block extents: the static index of the reading's blocks", () => {
  it("near(y, margin) gives, in reading order, exactly the laid-out blocks whose box spans y ± margin", () => {
    const reading = tallPage();
    expect(reading.blocks).toHaveLength(N);
    const extents = blockExtents(reading);
    const brute = (y: number, margin: number) =>
      reading.blocks.filter((b, i) => i !== 5 && y >= 30 * i - margin && y <= 30 * i + (i % 37 === 0 ? 700 : 20) + margin);
    for (const [y, margin] of [[0, 0], [150, 2], [151, 2], [255, 2], [256, 2], [1000, 40], [5000, 2], [11990, 2], [12500, 2], [-10, 5]] as const) {
      expect(extents.near(y, margin)).toEqual(brute(y, margin));
    }
  });

  it("after the measure, a query reads only the blocks it returns, and looks at the blocks of its bands, not every block", () => {
    const base = tallPage();
    let reads = 0;
    const counted = new Proxy(base.blocks, {
      get(t, k, r) {
        if (typeof k === "string" && /^\d+$/.test(k)) reads++;
        return Reflect.get(t, k, r);
      },
    });
    const reading = { ...base, blocks: counted } as Reading;
    const extents = blockExtents(reading);
    extents.near(0, 0); // the measure: every block once (the epoch's index)
    reads = 0;
    const found = extents.near(6000, 2);
    expect(found.length).toBeGreaterThan(0);
    expect(reads).toBe(found.length);
    // 256 px bands of 30 px blocks: about nine, plus the tall blocks that reach into the band.
    expect(extents.examined).toBeLessThan(30);
  });
});
