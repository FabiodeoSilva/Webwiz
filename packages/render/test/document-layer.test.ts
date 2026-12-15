import { Window } from "happy-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { createDocumentLayer, createPlaceholderWizard, WIZARD_SIZE } from "../src/index.js";

let doc: Document;
beforeEach(() => {
  const win = new Window({ url: "https://en.wikipedia.org/wiki/X" });
  doc = win.document as unknown as Document;
  doc.body.appendChild(doc.createElement("p")).textContent = "Article text";
});

describe("document layer (ADR-007, Section 5.10)", () => {
  it("is one host on <html>, after the page's own elements", () => {
    const layer = createDocumentLayer(doc, "ww-abc123");
    expect(doc.documentElement.lastElementChild).toBe(layer.host);
    expect(layer.host.id).toBe("ww-abc123");
  });

  it("keeps its contents in a closed shadow root", () => {
    const layer = createDocumentLayer(doc, "ww-1");
    expect(layer.host.shadowRoot).toBeNull();
    expect(layer.root.mode).toBe("closed");
  });

  it("covers the document, above everything, without catching clicks or being read aloud", () => {
    const { host } = createDocumentLayer(doc, "ww-1");
    expect(host.style.position).toBe("absolute");
    expect(host.style.top).toBe("0px");
    expect(host.style.left).toBe("0px");
    expect(host.style.zIndex).toBe("2147483647");
    expect(host.style.pointerEvents).toBe("none");
    expect(host.getAttribute("aria-hidden")).toBe("true");
    expect(host.style.width).toBe(`${doc.documentElement.scrollWidth}px`);
    expect(host.style.overflow).toBe("hidden"); // our contents can't widen the page
  });

  it("styles its contents from a <style> inside the shadow root", () => {
    const layer = createDocumentLayer(doc, "ww-1");
    expect(layer.root.querySelector("style")?.textContent).toContain(".wizard");
  });

  it("removes itself completely on destroy, and only once", () => {
    const layer = createDocumentLayer(doc, "ww-1");
    layer.destroy();
    layer.destroy();
    expect(doc.getElementById("ww-1")).toBeNull();
    expect(doc.documentElement.children.length).toBe(2);
  });
});

describe("placeholder wizard", () => {
  it("is an 18 × 44 px box moved by transform, in document coordinates", () => {
    const layer = createDocumentLayer(doc, "ww-1");
    const wizard = createPlaceholderWizard(layer);
    expect(WIZARD_SIZE).toEqual({ w: 18, h: 44 });
    wizard.moveTo(120, 340);
    expect(wizard.el.style.transform).toBe("translate3d(120px, 340px, 0px)");
    expect(wizard.position()).toEqual({ x: 120, y: 340 });
    expect(layer.root.contains(wizard.el)).toBe(true);
  });
});

describe("the placeholder wizard's poses (B2-06)", () => {
  it("hangs from a ledge, climbs, and stands again", () => {
    const wizard = createPlaceholderWizard(createDocumentLayer(doc, "ww-pose"));
    const classes = () => [...wizard.el.classList].sort();
    wizard.pose("hang");
    expect(classes()).toEqual(["hanging", "wizard"]);
    wizard.pose("climb");
    expect(classes()).toEqual(["climbing", "wizard"]);
    wizard.pose("stand");
    expect(classes()).toEqual(["wizard"]);
  });

  it("crouches and slides in a shorter box (B4)", () => {
    const wizard = createPlaceholderWizard(createDocumentLayer(doc, "ww-crouch"));
    wizard.size(18, 26);
    wizard.pose("crouch");
    expect([...wizard.el.classList].sort()).toEqual(["crouching", "wizard"]);
    expect([wizard.el.style.width, wizard.el.style.height]).toEqual(["18px", "26px"]);
    wizard.pose("slide");
    expect([...wizard.el.classList].sort()).toEqual(["sliding", "wizard"]);
  });
});
