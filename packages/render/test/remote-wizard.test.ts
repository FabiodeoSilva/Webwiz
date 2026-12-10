// The remote-wizard renderer (ADR-021, decision 8): two update intervals behind, labeled.
import { Window } from "happy-dom";
import { describe, expect, it } from "vitest";
import { createDocumentLayer, createEchoProp, createInterpolationBuffer, createRemoteWizard, INTERPOLATION_INTERVALS } from "../src/index.js";

describe("the interpolation buffer", () => {
  it("draws two update intervals behind, between the samples around that time", () => {
    const b = createInterpolationBuffer(100);
    expect(INTERPOLATION_INTERVALS).toBe(2);
    expect(b.delayMs).toBe(200);
    b.push({ t: 0, x: 0, y: 0, facing: 1 });
    expect(b.at(150)).toBeNull(); // the first sample isn't due yet
    b.push({ t: 100, x: 10, y: -20, facing: -1 });
    expect(b.at(200)).toEqual({ t: 0, x: 0, y: 0, facing: 1 });
    expect(b.at(225)).toEqual({ t: 25, x: 2.5, y: -5, facing: 1 });
    expect(b.at(280)).toMatchObject({ x: 8, y: -16, facing: -1 });
  });

  it("holds the last sample when updates stop, and drops one that arrives out of order", () => {
    const b = createInterpolationBuffer(100);
    b.push({ t: 0, x: 0, y: 0, facing: 1 });
    b.push({ t: 100, x: 10, y: 0, facing: 1 });
    b.push({ t: 50, x: 99, y: 99, facing: 1 });
    expect(b.at(250)).toMatchObject({ x: 5 });
    expect(b.at(900)).toMatchObject({ x: 10, y: 0 });
    b.clear();
    expect(b.at(900)).toBeNull();
  });

  it("keeps a bounded window", () => {
    const b = createInterpolationBuffer(100, 4);
    for (let i = 0; i < 10; i++) b.push({ t: i * 100, x: i, y: 0, facing: 1 });
    expect(b.at(200)).toBeNull(); // samples before t = 600 are gone
    expect(b.at(800)).toMatchObject({ x: 6 });
  });
});

describe("the remote wizard and its props", () => {
  const layer = () => createDocumentLayer(new Window({ url: "https://en.wikipedia.org/wiki/X" }).document as unknown as Document, "ww-1");

  it("is one labeled, translucent element, hidden until it has a position", () => {
    const l = layer();
    const echo = createRemoteWizard(l, { kind: "echo", label: "Your echo", w: 18, h: 44 });
    expect(l.root.querySelectorAll(".remote")).toHaveLength(1);
    expect(echo.el.dataset["label"]).toBe("Your echo");
    expect(echo.el.hidden).toBe(true);
    echo.moveTo({ x: 30, y: 40, facing: -1 });
    expect(echo.el.hidden).toBe(false);
    expect(echo.el.style.transform).toBe("translate3d(30px, 40px, 0px)");
    expect(echo.el.classList.contains("left")).toBe(true);
    expect(echo.position()).toEqual({ x: 30, y: 40 });
    echo.destroy();
    expect(l.root.querySelector(".remote")).toBeNull();
  });

  it("draws an echo's prop from its snapshot's words as text, not markup", () => {
    const l = layer();
    const p = createEchoProp(l, "<b>toaster</b>");
    p.moveTo({ x: 5, y: 6 });
    expect(p.el.textContent).toBe("<b>toaster</b>");
    expect(p.el.children).toHaveLength(0);
    p.moveTo(null);
    expect(p.el.hidden).toBe(true);
  });
});
