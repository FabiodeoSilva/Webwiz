// @vitest-environment happy-dom
// Source identity (decision record after #161, finding 6): a live word may break off
// only if its exact nodes are still in the page and still its ranges' containers, no
// range collapsed, its text is unchanged, and its geometry generation is current; and
// only if its claim is free and our sheet is there (finding 1). Matching text alone never
// authorizes a break.
import { beforeEach, describe, expect, it } from "vitest";
import { createLedger } from "../lib/ledger";
import { readPage, type GrabTarget } from "@webwiz/adapters";
import { blockRef } from "@webwiz/protocol";
import { admissibleOf, captureGrabSource, recordSource, sourceIntact } from "../lib/source";

let p: HTMLParagraphElement;
const textNode = () => p.firstChild as Text;
/** A range over [start, end) of the paragraph's first text node. */
const rangeOf = (start: number, end: number, node: Node = textNode()) => {
  const r = document.createRange();
  r.setStart(node, start);
  r.setEnd(node, end);
  return r;
};

beforeEach(() => {
  document.body.replaceChildren();
  p = document.createElement("p");
  p.textContent = "The toaster browns the bread.";
  document.body.append(p);
});

describe("finding 6: a live word's source checks", () => {
  it("intact while nothing changed", () => {
    const rec = recordSource([rangeOf(4, 11)], 3);
    expect(sourceIntact(rec, 3)).toBe(true);
  });

  it("a node disconnected and then reinserted: not intact once the mutation moved the generation on", () => {
    // In a browser the removal also moves the range off the node (checked in Chromium,
    // e2e/pieces.spec.ts); happy-dom's ranges don't follow, so this is the generation's case.
    const rec = recordSource([rangeOf(4, 11)], 0);
    const node = textNode();
    node.remove();
    p.append(node);
    expect(node.textContent).toBe("The toaster browns the bread.");
    expect(sourceIntact(rec, 1)).toBe(false);
  });

  it("identical text in a new node: not intact", () => {
    const rec = recordSource([rangeOf(4, 11)], 0);
    textNode().replaceWith(document.createTextNode("The toaster browns the bread."));
    expect(p.textContent).toBe("The toaster browns the bread.");
    expect(sourceIntact(rec, 0)).toBe(false);
  });

  it("identical text with a different style: not intact once the generation moved on", () => {
    const rec = recordSource([rangeOf(4, 11)], 5);
    p.style.fontSize = "40px"; // same nodes, same text, different geometry
    expect(sourceIntact(rec, 6)).toBe(false);
  });

  it("a change between measurement and fracture: not intact", () => {
    const rec = recordSource([rangeOf(4, 11)], 0);
    textNode().data = "The roaster browns the bread.";
    expect(sourceIntact(rec, 0)).toBe(false);
  });

  it("combining marks and multi-code-point characters: compared code unit for code unit", () => {
    p.textContent = "cafe\u0301 👩‍🍳 cook";
    const rec = recordSource([rangeOf(0, 5), rangeOf(6, 11)], 0);
    expect(sourceIntact(rec, 0)).toBe(true);
    textNode().data = "caf\u00e9\u0020👩‍🍳 cook"; // the same letters, precomposed: not the text read
    expect(sourceIntact(rec, 0)).toBe(false);
  });

  it("a range collapsed: not intact, though its node is there", () => {
    const r = rangeOf(4, 11);
    const rec = recordSource([r], 0);
    r.collapse(true);
    expect(sourceIntact(rec, 0)).toBe(false);
  });

  it("a word over two nodes: intact while both are its ranges' containers", () => {
    p.replaceChildren(document.createTextNode("toa"), document.createTextNode("ster"));
    const [a, b] = [p.childNodes[0]!, p.childNodes[1]!];
    const rec = recordSource([rangeOf(0, 3, a), rangeOf(0, 4, b)], 0);
    expect(sourceIntact(rec, 0)).toBe(true);
    b.remove();
    expect(sourceIntact(rec, 0)).toBe(false);
  });
});

describe("finding 1: the admissible set the engine is given", () => {
  const words = () => [
    { key: "a", interval: { block: "f:0", start: 4, end: 11 }, source: recordSource([rangeOf(4, 11)], 0) },
    { key: "b", interval: { block: "f:0", start: 12, end: 18 }, source: recordSource([rangeOf(12, 18)], 0) },
  ];

  it("every word whose checks pass, and the ones that failed (so the zone is read again)", () => {
    const ledger = createLedger();
    const w = words();
    expect(admissibleOf(w, { ledger, sheet: true, generation: 0 })).toEqual({ admissible: new Set(["a", "b"]), failed: [] });
    textNode().data = "The toaster BROWNS the bread.";
    expect(admissibleOf(w, { ledger, sheet: true, generation: 0 })).toEqual({ admissible: new Set(["a"]), failed: ["b"] });
  });

  it("overlapping grab and loose claims: a word whose interval another owner holds is not admissible", () => {
    const ledger = createLedger();
    expect(ledger.claim("l:p1", [{ block: "f:0", start: 10, end: 13 }])).toBe(true); // a character of each
    expect(admissibleOf(words(), { ledger, sheet: true, generation: 0 }).admissible).toEqual(new Set());
  });

  it("no sheet (the site dropped it): nothing is admissible, and nothing failed its own checks", () => {
    expect(admissibleOf(words(), { ledger: createLedger(), sheet: false, generation: 0 })).toEqual({ admissible: new Set(), failed: [] });
  });
});

describe("S2b pending text identity",()=>{
  const capture=()=>{
    const reading=readPage(document.body);
    const target:GrabTarget={kind:"word",el:p,box:{x:0,y:0,w:50,h:20},
      anchor:{kind:"text",block:blockRef(reading.blocks[0]!),offset:4},
      word:{start:4,end:11},text:"toaster"};
    return captureGrabSource(target,reading,document.body);
  };
  it("rejects a changed link destination even for a partial text selection", () => {
    const a = document.createElement("a");
    a.href = "/wiki/Toaster";
    a.textContent = "toaster";
    p.replaceChildren("The ", a, " browns the bread.");
    const reading = readPage(document.body);
    const current = captureGrabSource({ kind: "link", el: a, box: { x: 0, y: 0, w: 10, h: 10 },
      anchor: { kind: "text", block: blockRef(reading.blocks[0]!), offset: 4 },
      word: { start: 4, end: 5 }, text: "t" }, reading, document.body);
    expect(current()).toBe(true);
    a.href = "/wiki/Clock";
    expect(current()).toBe(false);
  });
  it("rejects a same-text replacement node",()=>{
    const current=capture();
    expect(current()).toBe(true);
    textNode().replaceWith(document.createTextNode(p.textContent!));
    expect(current()).toBe(false);
  });
  it("rejects a changed text node even if the selected substring survives",()=>{
    const current=capture();
    textNode().data="The toaster burns the bread.";
    expect(current()).toBe(false);
  });
});
