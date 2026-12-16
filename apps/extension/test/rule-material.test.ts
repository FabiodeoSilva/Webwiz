// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { ruleChunks, ruleMaterial } from "../lib/rule-material";
import type { Platform } from "@webwiz/sim";

describe("rule material sources", () => {
  it("uses a stable partition across overlapping zones", () => {
    const el = document.createElement("h2");
    const source = { el, side: "bottom" as const, whole: { x: 15, y: 70, w: 103, h: 2 }, color: "rgb(5, 5, 5)" };
    const a = ruleChunks(source, 24, 15, 100), b = ruleChunks(source, 24, 55, 130);
    expect(a.find(x => x.index === 2)).toEqual(b.find(x => x.index === 2));
    expect(ruleChunks(source, 24, 0, 200).reduce((n,c) => n + c.box.w,0)).toBeCloseTo(103);
  });
  it("recognizes a real straight bottom border, but not a merged or dashed owner", () => {
    const el = document.createElement("h2"); document.body.append(el);
    el.getBoundingClientRect = () => new DOMRect(10, 20, 96, 30);
    const style = { visibility: "visible", transform: "none", opacity: "1", borderImageSource: "none",
      borderTopWidth: "0px", borderBottomWidth: "2px", borderLeftWidth: "0px", borderRightWidth: "0px",
      borderBottomStyle: "solid", borderBottomColor: "rgb(5, 5, 5)", borderTopLeftRadius: "0px",
      borderTopRightRadius: "0px", borderBottomLeftRadius: "0px", borderBottomRightRadius: "0px" };
    const win = { scrollX: 0, scrollY: 0, getComputedStyle: () => style } as unknown as Window;
    const p: Platform = { id: 0, x0: 10, x1: 106, y: 48, thickness: 2, kind: "rule", blockId: -1, charStart: 0, charEnd: 0 };
    expect(ruleMaterial(p, el, win)?.side).toBe("bottom");
    expect(ruleMaterial({ ...p, x1: 206 }, el, win)).toBeNull();
    style.borderBottomStyle = "dashed";
    expect(ruleMaterial(p, el, win)).toBeNull();
    el.remove();
  });
});
