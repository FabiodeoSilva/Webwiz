import { Window } from "happy-dom";
import { beforeEach, describe, expect, it } from "vitest";
import { createScreenLayer } from "../src/index.js";

let doc: Document;
beforeEach(() => {
  doc = new Window({ url: "https://en.wikipedia.org/wiki/X" }).document as unknown as Document;
});

describe("screen layer (ADR-007, Section 5.10)", () => {
  it("is one host on <html>, pinned to the screen, above everything, never catching clicks", () => {
    const layer = createScreenLayer(doc, "ww-s1");
    expect(doc.documentElement.lastElementChild).toBe(layer.host);
    expect(layer.host.style.position).toBe("fixed");
    expect(layer.host.style.zIndex).toBe("2147483647");
    expect(layer.host.style.pointerEvents).toBe("none");
    expect(layer.host.shadowRoot).toBeNull();
    expect(layer.root.mode).toBe("closed");
  });

  it("shows the arrow only when asked, hidden from screen readers", () => {
    const layer = createScreenLayer(doc, "ww-s1");
    const arrow = layer.root.querySelector(".arrow") as HTMLElement;
    expect(arrow.hidden).toBe(true);
    expect(arrow.getAttribute("aria-hidden")).toBe("true");
    layer.pointTo({ x: 500, y: 24, angle: -Math.PI / 2 });
    expect(arrow.hidden).toBe(false);
    expect(arrow.style.transform).toContain("translate3d(491px, 14px, 0px)");
    layer.pointTo(null);
    expect(arrow.hidden).toBe(true);
  });

  it("writes the arrow's style only when it changes, though the browser reads it back rounded (ADR-019)", () => {
    const layer = createScreenLayer(doc, "ww-s1");
    const arrow = layer.root.querySelector(".arrow") as HTMLElement;
    const writes: string[] = [];
    const style = {
      get transform() {
        return "rotate(0.463648rad)"; // rounded, as Chrome returns it
      },
      set transform(v: string) {
        writes.push(v);
      },
    };
    Object.defineProperty(arrow, "style", { value: style });
    const to = { x: 500, y: 24, angle: Math.atan2(1, 2) };
    layer.pointTo(to);
    layer.pointTo(to);
    layer.pointTo({ ...to });
    expect(writes).toHaveLength(1);
    layer.pointTo({ ...to, x: 501 });
    expect(writes).toHaveLength(2);
  });

  it("leaves nothing behind", () => {
    const before = [...doc.documentElement.children];
    createScreenLayer(doc, "ww-s1").destroy();
    expect([...doc.documentElement.children]).toEqual(before);
  });
});
