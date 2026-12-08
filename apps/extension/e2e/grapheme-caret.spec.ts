// Pins Chromium's caret on skin-tone modifiers (week 4 rulings, 2). The browser's
// hit test (caretPositionFromPoint: the S11 check, and where a player points) joins a
// modifier to the character before it within one text node, as Unicode does, but
// never across text nodes: a modifier that starts its own <span> is a character of
// its own. The adapters' graphemes do the same, through text-node breaks
// (adapters/wikipedia/grapheme.ts, anchors.ts textBreaks). If a Chromium update
// changes either, this fails, and grapheme.ts and the S11 matrix must follow.
import { expect, test } from "./fixtures";
import { probeScript } from "./support/probe";

const CASES = [
  "a 🏽b", // after a space, one text node: joined
  "x🏿y", // after a letter: joined
  "👋🏽 hi", // after an emoji that takes one: joined
  "👩🏾‍🚀 ok", // inside a ZWJ sequence: one character
  "a <span>🏽</span>b", // starting its own text node: a character of its own
  "x <b>🏿 y</b>", // the same, with text after it in the node
];

test("Chromium's hit-test caret stops match the adapters' graphemes on skin-tone modifiers", async ({ context }) => {
  const page = await context.newPage();
  await page.setContent(`<!doctype html><meta charset="utf-8"><body style="font:20px sans-serif">${CASES.map((t, i) => `<p id="c${i}">${t}</p>`).join("")}</body>`);
  await page.addScriptTag({ content: await probeScript() });
  const results = await page.evaluate((count) => {
    const probe = (globalThis as { __anchorProbe?: { graphemeStarts(t: string, breaks?: number[]): number[] } }).__anchorProbe!;
    const out = [];
    for (let i = 0; i < count; i++) {
      const p = document.getElementById(`c${i}`)!;
      // The paragraph's text nodes, each with where it starts in the joined text.
      const nodes: { node: Node; at: number }[] = [];
      let text = "";
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT);
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        nodes.push({ node: n, at: text.length });
        text += n.nodeValue;
      }
      const range = document.createRange();
      range.selectNodeContents(p);
      const box = range.getBoundingClientRect();
      // Every caret position the hit test gives along the line, in joined-text offsets.
      const offsets = new Set<number>();
      for (let x = box.left - 2; x <= box.right + 2; x += 0.5) {
        const pos = document.caretPositionFromPoint(x, box.top + box.height / 2);
        const hit = nodes.find((n) => n.node === pos?.offsetNode);
        if (pos && hit) offsets.add(hit.at + pos.offset);
      }
      const browser = [...offsets].filter((o) => o < text.length).sort((a, b) => a - b);
      const breaks = nodes.map((n) => n.at).filter((a) => a > 0);
      out.push({ text, browser, ours: probe.graphemeStarts(text, breaks) });
    }
    return out;
  }, CASES.length);
  for (const r of results) {
    console.log(JSON.stringify(r.text), "hit test", r.browser, "ours", r.ours);
    expect(r.ours, `"${r.text}": Chromium's caret changed; update adapters/wikipedia/grapheme.ts and rerun the S11 matrix`).toEqual(r.browser);
  }
  // Both behaviors are really exercised: joined in one node, split at a node start.
  expect(results[0]!.browser).toEqual([0, 1, 4]);
  expect(results[4]!.browser).toEqual([0, 1, 2, 4]);
});
