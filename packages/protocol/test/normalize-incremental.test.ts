// Resumable normalization (extension doc, Section 5.5; ruling 4 on the week 2
// report): the scan pauses between blocks, so its slices stay within budget.
// Pausing must never change the output.
import { describe, expect, it } from "vitest";
import { createNormalizer, normalize } from "../src/index.js";
import { contentTree as parseHtml } from "./support/html.js";

const PAGE = `<div class="mw-parser-output">
  <p>First <b>bold</b> paragraph.</p>
  <h2>History</h2>
  <p>Second.</p>
  <ul><li>One <a href="/wiki/X">link</a></li><li>Two</li></ul>
  <table class="infobox"><caption>Box</caption><tr><th class="infobox-label">Kind</th><td>Kettle</td></tr></table>
  <figure><a href="/wiki/File:K.jpg">img</a><figcaption>A kettle</figcaption></figure>
  <p>Second.</p>
  <blockquote><p>Quoted</p></blockquote>
  <h3>Sub</h3><table><tr><td>Cell <p>nested</p></td></tr></table>
</div>`;

describe("createNormalizer", () => {
  it("gives exactly normalize's blocks, pausing after every block", () => {
    const root = parseHtml(PAGE);
    const n = createNormalizer(root, { spans: true });
    let pauses = 0;
    while (!n.step(() => true)) pauses++;
    expect(pauses).toBeGreaterThan(5);
    expect(n.blocks()).toEqual(normalize(root, { spans: true })); // the same tree: text-node labels match
  });

  it("gives the same blocks however it is sliced", () => {
    const expected = normalize(parseHtml(PAGE));
    for (const every of [1, 2, 3, 7, 1000]) {
      const n = createNormalizer(parseHtml(PAGE));
      let count = 0;
      while (!n.step(() => ++count % every === 0));
      expect(n.blocks(), `pause every ${every}`).toEqual(expected);
    }
  });

  it("has no blocks until it is done", () => {
    const n = createNormalizer(parseHtml(PAGE));
    n.step(() => true);
    expect(n.done).toBe(false);
    expect(() => n.blocks()).toThrow();
  });
});

describe("the normalizer's work counter (ADR-017, amendment 1)", () => {
  it("counts elements walked, at most 32 between pauses", () => {
    const n = createNormalizer(parseHtml(PAGE));
    let last = 0;
    while (!n.step(() => true)) {
      expect(n.walked - last).toBeLessThanOrEqual(32);
      last = n.walked;
    }
    expect(n.walked).toBeGreaterThan(20);
  });
});
