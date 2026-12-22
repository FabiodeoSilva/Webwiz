// @vitest-environment happy-dom
// Test hardening 06 (#169), ported to the group's source witness (lib/source.ts,
// captureGrabSource): a pending grab publishes only onto the exact source it asked for.
import { beforeEach, describe, expect, it } from "vitest";
import { readPage, type GrabTarget } from "@webwiz/adapters";
import { blockRef } from "@webwiz/protocol";
import { captureGrabSource } from "../lib/source";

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
const witness = () => {
  const { r, target } = selected();
  return captureGrabSource(target, r, root);
};

describe("a pending grab's exact source", () => {
  it("survives a layout-only change", () => {
    const intact = witness();
    p.style.fontSize = "42px";
    expect(intact()).toBe(true);
  });

  it("rejects the same text in a replacement node", () => {
    const intact = witness();
    p.firstChild!.replaceWith(document.createTextNode(p.textContent!));
    expect(p.textContent).toBe("The toaster browns the bread.");
    expect(intact()).toBe(false);
  });

  it("rejects an edit in the same node, and a shortened text", () => {
    const intact = witness();
    (p.firstChild as Text).data = "The roaster browns the bread.";
    expect(intact()).toBe(false);
    const again = witness();
    (p.firstChild as Text).data = "x";
    expect(again()).toBe(false);
  });

  it("rejects a source moved outside its original content root", () => {
    const intact = witness();
    document.body.append(p);
    expect(intact()).toBe(false);
  });

  it("whole-element text rejects replacement of a descendant with identical text", () => {
    const { r, target } = selected();
    const intact = captureGrabSource({ ...target, word: undefined, text: p.textContent }, r, root);
    expect(intact()).toBe(true);
    p.firstChild!.replaceWith(document.createTextNode(p.textContent!));
    expect(intact()).toBe(false);
  });

  it("rejects a same-node image resource swap or a same-text link destination swap", () => {
    const link = document.createElement("a");
    link.href = "https://en.wikipedia.org/wiki/Old";
    link.textContent = "Portal";
    p.replaceChildren(link);
    const { r, target } = selected(link, "link");
    const a = captureGrabSource({ ...target, word: undefined, text: "Portal" }, r, root);
    expect(a()).toBe(true);
    link.href = "https://en.wikipedia.org/wiki/New";
    expect(a()).toBe(false);

    const img = document.createElement("img");
    img.src = "https://upload.wikimedia.org/wikipedia/commons/a/a0/Old.png";
    root.append(img);
    const b = captureGrabSource({ ...target, el: img, kind: "image", word: undefined, text: null }, r, root);
    expect(b()).toBe(true);
    img.src = "https://upload.wikimedia.org/wikipedia/commons/a/a0/New.png";
    expect(b()).toBe(false);
  });
});
