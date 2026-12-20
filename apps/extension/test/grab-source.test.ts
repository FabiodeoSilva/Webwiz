// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from "vitest";
import { readPage, type GrabTarget } from "@webwiz/adapters";
import { blockRef } from "@webwiz/protocol";
import { captureGrabSource, grabSourceIntact } from "../lib/grab-source";

let root: HTMLElement;
let p: HTMLParagraphElement;
const box = { x: 10, y: 10, w: 60, h: 20 };
beforeEach(() => {
  document.body.replaceChildren();
  root = document.createElement("article");
  p = document.createElement("p");
  p.textContent = "The toaster browns the bread.";
  root.append(p);
  document.body.append(root);
});

const selected = (el = p as Element, kind: GrabTarget["kind"] = "word") => {
  const r = readPage(root);
  const b = r.blocks[0]!;
  const target: GrabTarget = { el, kind, box, anchor: { kind: "text", block: blockRef(b), offset: 4 }, text: "toaster", word: { start: 4, end: 11 } };
  return { r, target };
};
const proof = () => {
  const { r, target } = selected();
  const s = captureGrabSource(target, r, root);
  if (!s) throw new Error("fixture source refused");
  return s;
};

describe("a pending grab's exact source", () => {
  it("survives a layout-only change and does not have to find the word again", () => {
    const s = proof();
    p.style.fontSize = "42px";
    expect(grabSourceIntact(s)).toBe(true);
    expect(s.ranges.map(r => r.toString())).toEqual(["toaster"]);
  });

  it("rejects the same text in a replacement node", () => {
    const s = proof();
    p.firstChild!.replaceWith(document.createTextNode(p.textContent!));
    expect(p.textContent).toBe("The toaster browns the bread.");
    expect(grabSourceIntact(s)).toBe(false);
  });

  it("rejects an edit in the same node and refuses an out-of-date reading", () => {
    const { r, target } = selected();
    const s = proof();
    (p.firstChild as Text).data = "The roaster browns the bread.";
    expect(grabSourceIntact(s)).toBe(false);
    expect(captureGrabSource(target, r, root)).toBeNull();
    (p.firstChild as Text).data = "x";
    expect(captureGrabSource(target, r, root)).toBeNull();
  });

  it("rejects a source moved outside its original content root", () => {
    const s = proof();
    document.body.append(p);
    expect(grabSourceIntact(s)).toBe(false);
  });

  it("whole-element text rejects replacement of a descendant with identical text", () => {
    const { r, target } = selected();
    const whole: GrabTarget = { ...target, word: undefined, text: p.textContent };
    const s = captureGrabSource(whole, r, root)!;
    expect(grabSourceIntact(s)).toBe(true);
    p.firstChild!.replaceWith(document.createTextNode(p.textContent!));
    expect(grabSourceIntact(s)).toBe(false);
  });

  it("rejects a same-node image resource swap or a same-text link destination swap", () => {
    const link = document.createElement("a");
    link.href = "https://en.wikipedia.org/wiki/Old";
    link.textContent = "Portal";
    p.replaceChildren(link);
    const { r, target } = selected(link, "link");
    const a = captureGrabSource({ ...target, word: undefined, text: "Portal" }, r, root)!;
    expect(grabSourceIntact(a)).toBe(true);
    link.href = "https://en.wikipedia.org/wiki/New";
    expect(grabSourceIntact(a)).toBe(false);

    const img = document.createElement("img");
    img.src = "https://upload.wikimedia.org/wikipedia/commons/a/a0/Old.png";
    root.append(img);
    const b = captureGrabSource({ ...target, el: img, kind: "image", word: undefined, text: null }, r, root)!;
    expect(grabSourceIntact(b)).toBe(true);
    img.src = "https://upload.wikimedia.org/wikipedia/commons/a/a0/New.png";
    expect(grabSourceIntact(b)).toBe(false);
  });
});
