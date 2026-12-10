// Hits become reactions after the frame, at most MAX_HIT_CLASSIFICATIONS per frame
// (ADR-021, decision 2); the rest wait. happy-dom lays nothing out, so boxes are faked.
import { createClassifier, readPage } from "@webwiz/adapters";
import { CLASSIFIER_RULES, MAX_HIT_CLASSIFICATIONS, MAX_PENDING_HITS } from "@webwiz/content";
import { createDocumentLayer } from "@webwiz/render";
import { buildLevel, type Hit } from "@webwiz/sim";
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createHitReactions } from "../lib/reactions";

const setup = () => {
  const win = new Window({ url: "https://en.wikipedia.org/wiki/X" });
  const doc = new win.DOMParser().parseFromString(
    `<!doctype html><body><div class="mw-parser-output"><h2 id="h">History</h2><table id="t"><tr><td>x</td></tr></table></div></body>`,
    "text/html",
  ) as unknown as Document;
  const rect = (x: number, y: number, w: number, h: number) => ({ left: x, top: y, width: w, height: h, right: x + w, bottom: y + h, x, y, toJSON() {} }) as DOMRect;
  const h = doc.getElementById("h")!;
  h.getBoundingClientRect = () => rect(0, 0, 400, 30);
  const t = doc.getElementById("t")!;
  t.getBoundingClientRect = () => rect(0, 100, 300, 200);
  const root = doc.querySelector(".mw-parser-output")!;
  const reading = readPage(root);
  const reactions = createHitReactions({
    win: win as unknown as globalThis.Window,
    root,
    layer: createDocumentLayer(doc, "ww-1"),
    reading: () => reading,
    classifier: createClassifier(CLASSIFIER_RULES),
    reducedMotion: false,
    solidOwner: (box) => (box.y === 100 ? t : null),
  });
  const level = buildLevel({ platforms: [{ x0: 0, x1: 400, y: 0, blockId: 0, charStart: 0, charEnd: 7, kind: "block-top" }], solids: [{ x: 0, y: 100, w: 300, h: 200, blockId: -1 }], width: 1000, height: 1000, contentEmPx: 16 });
  return { reactions, level };
};

const onTable = (n: number): Hit[] => Array.from({ length: n }, (_, i) => ({ prop: i + 1, on: "solid", id: 0, blockId: -1, x: 10 + i, y: 100, speed: 500 }));

describe("hit reactions after the frame (ADR-021, decision 2)", () => {
  it(`classifies at most ${MAX_HIT_CLASSIFICATIONS} hits per frame; the rest wait a frame`, () => {
    const { reactions, level } = setup();
    reactions.queue(onTable(6), level);
    expect(reactions.due()).toBe(true);
    reactions.afterFrame();
    expect(reactions.status()).toMatchObject({ total: MAX_HIT_CLASSIFICATIONS, pending: 6 - MAX_HIT_CLASSIFICATIONS, maxPerFrame: MAX_HIT_CLASSIFICATIONS });
    reactions.afterFrame();
    expect(reactions.status()).toMatchObject({ total: 6, pending: 0, missed: 0 });
    expect(reactions.due()).toBe(false);
  });

  it("gives a solid's hit to its element and a platform's to its block, by material", () => {
    const { reactions, level } = setup();
    reactions.queue([...onTable(1), { prop: 9, on: "platform", id: 0, blockId: 0, x: 20, y: 0, speed: 500 }], level);
    reactions.afterFrame();
    expect(reactions.status().played.map((p) => [p.tag, p.kind, p.material])).toEqual([["table", "table", "crate"], ["h2", "heading", "stone"]]);
  });

  it(`keeps at most ${MAX_PENDING_HITS} hits waiting, dropping the oldest`, () => {
    const { reactions, level } = setup();
    reactions.queue(onTable(MAX_PENDING_HITS + 5), level);
    expect(reactions.status().pending).toBe(MAX_PENDING_HITS);
  });
});
