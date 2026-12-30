// @vitest-environment happy-dom
// The grab cue's lift looks redraw a word from its text and computed style (owner, 2026-12-30).
import { describe, expect, it } from "vitest";
import type { GrabTarget } from "@webwiz/adapters";
import { inkOf, paperOf } from "../lib/cue-ink";

describe("the ink the lift looks redraw", () => {
  it("takes the paper from the first opaque background above the word, else white", () => {
    document.body.replaceChildren();
    const box = document.createElement("div");
    box.style.backgroundColor = "rgb(234, 236, 240)";
    const p = document.createElement("p");
    p.style.backgroundColor = "rgba(0, 0, 0, 0)";
    box.append(p);
    document.body.append(box);
    expect(paperOf(window, p)).toBe("rgb(234, 236, 240)");
    const bare = document.createElement("p");
    document.body.append(bare);
    expect(paperOf(window, bare)).toBe("rgb(255, 255, 255)");
  });
  it("is the target's text with its element's font and colour; nothing for an image", () => {
    document.body.replaceChildren();
    const p = document.createElement("p");
    p.style.cssText = "color: rgb(51, 102, 204); font: italic 700 20px serif";
    p.textContent = "toaster";
    document.body.append(p);
    // happy-dom has no hit testing: the point finds the word's own element, as the page's would.
    Object.assign(document, { elementsFromPoint: () => [p] });
    const target = { kind: "word", el: p, box: { x: 0, y: 0, w: 60, h: 20 }, text: "toaster" } as unknown as GrabTarget;
    const ink = inkOf(document, target);
    expect(ink).toMatchObject({ text: "toaster", color: "rgb(51, 102, 204)", paper: "rgb(255, 255, 255)" });
    expect(ink?.font).toContain("italic");
    expect(ink?.font).toContain("20px");
    expect(inkOf(document, { ...target, kind: "image", text: null } as unknown as GrabTarget)).toBeUndefined();
  });
});
