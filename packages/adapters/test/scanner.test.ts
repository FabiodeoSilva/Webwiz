// The scanner's slicing (ruling 4 on the week 2 report), on a fake layout and a
// fake clock: frames end within their budget, and a slow unit never stalls the scan.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createScanner, type Box, type TextLayout } from "../src/index.js";

const page = (paragraphs: number) => {
  const win = new Window({ url: "https://en.wikipedia.org/wiki/X", width: 1280, height: 800 });
  const doc = win.document as unknown as Document;
  const root = doc.createElement("div");
  root.className = "mw-parser-output";
  for (let i = 0; i < paragraphs; i++) {
    const p = doc.createElement("p");
    p.textContent = `Paragraph ${i} `.repeat(30); // about 400 characters: 10 lines of 40
    root.appendChild(p);
  }
  doc.body.appendChild(root);
  return { win: win as unknown as globalThis.Window, doc, root };
};

/** Lines of 40 characters, 20 px apart; every character read costs `cost(n)` ms on the fake clock. */
const fakeLayout = (clock: { t: number }, cost: (call: number) => number): TextLayout => {
  let calls = 0;
  const lineBox = (line: number, chars: number): Box => ({ left: 0, right: chars * 8, top: line * 20, bottom: line * 20 + 16 });
  return {
    fragments: (node) => {
      const n = (node.nodeValue ?? "").length;
      return Array.from({ length: Math.ceil(n / 40) }, (_, i) => lineBox(i, Math.min(40, n - i * 40)));
    },
    charBox: (_node, k) => {
      clock.t += cost(calls++);
      return { left: (k % 40) * 8, right: (k % 40) * 8 + 8, top: Math.floor(k / 40) * 20, bottom: Math.floor(k / 40) * 20 + 16 };
    },
    contentBoxes: () => [],
  };
};

const run = (budget: number, cost: (call: number) => number) => {
  const { win, doc, root } = page(40);
  const clock = { t: 0 };
  const scanner = createScanner({ doc, win, root, density: "A", now: () => clock.t, layout: fakeLayout(clock, cost) });
  const frames: number[] = [];
  for (let f = 0; f < 5000; f++) {
    const start = clock.t;
    const done = scanner.step(budget);
    frames.push(clock.t - start);
    clock.t += 16; // the rest of the frame
    if (done) return { frames, scanner };
  }
  throw new Error(`not done after 5000 frames (${scanner.progress.scanned} of ${scanner.progress.total})`);
};

describe("scanner slicing", () => {
  it("ends every frame within its budget, and finishes", () => {
    const { frames, scanner } = run(2, () => 0.03);
    expect(Math.max(...frames)).toBeLessThanOrEqual(2);
    expect(scanner.progress).toMatchObject({ scanned: 40, total: 40 });
    const lines = Array.from({ length: 40 }, (_, i) => Math.ceil(`Paragraph ${i} `.repeat(30).length / 40)).reduce((a, b) => a + b);
    expect(scanner.levelInput().platforms.length).toBe(lines); // one platform per 40-character line
  });

  it("keeps going after a unit slower than the whole budget", () => {
    const { frames, scanner } = run(2, (call) => (call === 500 ? 5 : 0.03));
    expect(scanner.progress.scanned).toBe(40);
    expect(frames.filter((f) => f > 2).length).toBe(1); // only the frame holding the slow unit
  });
});
