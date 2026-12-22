// Source identity in Chromium (decision record after #161, finding 6): lib/text-source.ts
// itself, run in a page. In a browser, removing a node moves a range's boundary off it
// (DOM live ranges), so a word whose node was taken out and put back is no longer its
// source even when no mutation reached the game (happy-dom's ranges don't follow).
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import { expect, test } from "./fixtures";

const SOURCE = stripTypeScriptTypes(readFileSync(new URL("../lib/text-source.ts", import.meta.url), "utf8"));

test("the generation unchanged: a node taken out and put back, identical text in a new node, a node split inside the word: none intact", async ({ context }) => {
  const page = await context.newPage();
  await page.setContent("<p id=p>The toaster browns the bread.</p>");
  await page.addScriptTag({ type: "module", content: `${SOURCE}\nwindow.source = { recordSource, sourceIntact: textSourceIntact };` });
  await expect.poll(() => page.evaluate(() => "source" in window), {
    message: "The standalone DOM identity module must register", timeout: 3000,
  }).toBe(true);
  const out = await page.evaluate(() => {
    const { recordSource, sourceIntact } = (window as unknown as { source: { recordSource(r: Range[], g: number): unknown; sourceIntact(s: unknown, g: number): boolean } }).source;
    const p = document.getElementById("p")!;
    const range = (node: Node) => {
      const r = document.createRange();
      r.setStart(node, 4);
      r.setEnd(node, 11);
      return r;
    };
    const first = recordSource([range(p.firstChild!)], 0);
    const before = sourceIntact(first, 0);
    const node = p.firstChild!;
    node.remove();
    p.append(node);
    const reinserted = sourceIntact(first, 0);
    const second = recordSource([range(p.firstChild!)], 0);
    p.firstChild!.replaceWith(document.createTextNode("The toaster browns the bread."));
    const replaced = sourceIntact(second, 0);
    // A node split inside the word (a script wrapping part of it): the same text, but the range now ends in another node.
    const third = recordSource([range(p.firstChild!)], 0);
    (p.firstChild as Text).splitText(7);
    const split = { intact: sourceIntact(third, 0), text: (third as { ranges: Range[] }).ranges[0]!.toString() };
    return { before, reinserted, replaced, split, text: p.textContent };
  });
  expect(out).toEqual({ before: true, reinserted: false, replaced: false, split: { intact: false, text: "toaster" }, text: "The toaster browns the bread." });
});
