// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { sourceOf, structuralPath } from "@webwiz/adapters";
import { createDocumentLayer } from "@webwiz/render";
import { buildLevel } from "@webwiz/sim";
import { createHoles, ruleClip } from "../lib/holes";
import { measureRule, ruleSegments } from "../lib/rule-pieces";
import { isRuleSource, sourceIntact } from "../lib/source";
import { createLedger } from "../lib/ledger";

afterEach(() => { vi.restoreAllMocks(); document.adoptedStyleSheets = []; document.body.replaceChildren(); });

describe("P3 standalone rule fragments", () => {
  it("measures actual thickness, matches scanner identity, and keeps stable fractions across the live zone", () => {
    const hr = document.body.appendChild(document.createElement("hr"));
    vi.spyOn(hr, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 96, 2));
    const style = {
      visibility: "visible", opacity: "1", transform: "none", clipPath: "none", backgroundImage: "none",
      boxShadow: "none", filter: "none", borderRadius: "0px", borderLeftWidth: "0px", borderRightWidth: "0px",
      borderTopWidth: "0px", borderBottomWidth: "0px", backgroundColor: "rgb(100, 120, 130)", content: "normal",
    } as CSSStyleDeclaration;
    vi.spyOn(window, "getComputedStyle").mockReturnValue(style);
    const p = { id: 0, x0: 100, x1: 196, y: 200, kind: "rule" as const, blockId: -1, charStart: 0, charEnd: 0, source: sourceOf(hr) };
    const z = { x: 0, y: 100, w: 300, h: 200 };
    const all = measureRule(hr, p, z, 7, false, 16);
    expect(all.map((a) => a.box)).toEqual([100, 124, 148, 172].map((x) => ({ x, y: 200, w: 24, h: 2 })));
    expect(all.every((a) => isRuleSource(a.source) && sourceIntact(a.source, 7))).toBe(true);
    expect(measureRule(hr, { ...p, x1: 220 }, z, 7, false, 16)).toEqual([]);
    expect(measureRule(hr, p, { ...z, x: 124, w: 48 }, 7, false, 16).map((a) => a.key)).toEqual(all.slice(1, 3).map((a) => a.key));
    expect(ruleSegments({ x: 100, y: 200, w: 120, h: 2 }, z)).toHaveLength(5);
    const ledger = createLedger();
    expect(ledger.claim("held", [all[1]!.interval])).toBe(true);
    const changed = ruleSegments({ x: 100, y: 200, w: 120, h: 2 }, z);
    expect(ledger.ownerOf({ block: all[1]!.interval.block, start: changed[2]!.from, end: changed[2]!.to })).toBe("held");
    hr.remove();
    expect(sourceIntact(all[0]!.source, 7)).toBe(false);
  });

  it("opens a real platform hole, clips only its owned fraction, refuses a duplicate, and restores byte-identical DOM", () => {
    const hr = document.body.appendChild(document.createElement("hr"));
    const before = document.body.outerHTML;
    vi.spyOn(hr, "getBoundingClientRect").mockReturnValue(new DOMRect(100, 200, 96, 2));
    const layer = createDocumentLayer(document, "rule-test");
    const holes = createHoles({ doc: document, win: window, layer });
    const level = buildLevel({ platforms: [{ x0: 100, x1: 196, y: 200, kind: "rule", blockId: -1, charStart: 0, charEnd: 0 }], solids: [], width: 500, height: 500, contentEmPx: 16 });
    holes.setLevel(level);
    const a = { kind: "rule" as const, el: hr, selector: structuralPath(document, hr)!, from: 0.25, to: 0.5, color: "rgb(80, 90, 100)", generation: 0 };
    const r = { x: 124, y: 200, w: 24, h: 2 };
    const id = holes.openRule(a, [r])!;
    expect(id).not.toBeNull();
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[100, 124], [148, 196]]);
    expect(holes.openRule(a, [r])).toBeNull();
    const css = [...document.adoptedStyleSheets[0]!.cssRules].map((v) => v.cssText).join("\n");
    expect(css).toContain("clip-path");
    expect(ruleClip(a.selector, [a])).toContain("25.00000% 100%, 25.00000% 0%, 50.00000% 0%");
    expect(document.body.outerHTML).toBe(before);
    const b = { ...a, from: 0.75, to: 1 };
    expect(holes.openRule(b, [{ x: 172, y: 200, w: 24, h: 2 }])).not.toBeNull();
    holes.close(id);
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[100, 172]]);
    holes.close(2);
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[100, 196]]);
    expect(document.adoptedStyleSheets).toHaveLength(0);
    holes.dispose();
    layer.destroy();
    expect(document.body.outerHTML).toBe(before);
  });
});
