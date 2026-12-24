// B4's report decides nothing, but its recommendation is what the owner reads first:
// pin when a load counts as held and which renderer is proposed.
import { describe, expect, it } from "vitest";
import { heldUpTo, holds, LOADS, recommend, report, type Point, type Renderer } from "../e2e/bench/letters-report";

const summary = (p95: number, max = p95 * 2) => ({ n: 1000, p50: p95 / 2, p95, p99: p95 * 1.5, max, mean: p95 / 2 });
const point = (renderer: Renderer, load: number, over: Partial<Point> = {}): Point => ({
  renderer, load, atoms: { min: load - 5, mean: load - 2, max: load }, reached: true, fps: 60,
  gameFrameMs: summary(2), rafGapMs: summary(17, 40), layerElements: load + 10, heapMb: 40, domNodes: 9000, canvasAtoms: 0, rebuilds: 0, ...over,
});
const all = (renderer: Renderer, over: (load: number) => Partial<Point> = () => ({})) => LOADS.map((l) => point(renderer, l, over(l)));

describe("B4's letter-budget report", () => {
  it("a load holds only if it was reached and meets every target", () => {
    expect(holds(point("dom", 30))).toBe(true);
    expect(holds(point("dom", 30, { fps: 54.9 }))).toBe(false);
    expect(holds(point("dom", 30, { gameFrameMs: summary(4.01) }))).toBe(false);
    expect(holds(point("dom", 30, { rafGapMs: summary(17, 101) }))).toBe(false);
    expect(holds(point("dom", 30, { reached: false }))).toBe(false);
  });

  it("a renderer holds up to the last load before its first miss, even if a higher one passes", () => {
    expect(heldUpTo(all("dom"), "dom")).toBe(200);
    expect(heldUpTo(all("dom", (l) => (l === 120 ? { fps: 40 } : {})), "dom")).toBe(60);
    expect(heldUpTo(all("dom", (l) => (l === 30 ? { fps: 40 } : {})), "dom")).toBe(0);
    expect(heldUpTo(all("dom"), "preview-canvas")).toBe(0); // not measured
  });

  it("proposes the renderer that holds the most, the release DOM renderer on a tie, and 30 if nothing holds", () => {
    const domTo60 = all("dom", (l) => (l > 60 ? { fps: 40 } : {}));
    expect(recommend([...domTo60, ...all("preview-canvas", (l) => (l > 120 ? { fps: 40 } : {}))])).toMatchObject({ cap: 120, renderer: "preview-canvas" });
    expect(recommend([...all("dom"), ...all("preview-canvas")])).toMatchObject({ cap: 200, renderer: "dom" });
    expect(recommend([...all("preview-dom"), ...all("preview-canvas")])).toMatchObject({ cap: 200, renderer: "preview-dom" });
    expect(recommend(all("dom", () => ({ fps: 30 })))).toMatchObject({ cap: 30, renderer: "dom" });
    // The architect's variants: proposed when they hold more, behind the others on a tie.
    expect(recommend([...domTo60, ...all("preview-body", (l) => (l > 120 ? { fps: 40 } : {})), ...all("preview-bake", (l) => (l > 60 ? { fps: 40 } : {}))])).toMatchObject({ cap: 120, renderer: "preview-body" });
    expect(recommend([...all("preview-canvas"), ...all("preview-body"), ...all("preview-bake")])).toMatchObject({ cap: 200, renderer: "preview-canvas" });
    expect(recommend([...all("preview-body"), ...all("preview-bake")])).toMatchObject({ cap: 200, renderer: "preview-body" });
  });

  it("says plainly when it isn't the reference machine, and marks a load that wasn't reached", () => {
    const text = report({ cpu: "Test CPU", logicalCores: 4, totalMemoryGb: 16, os: "linux", chrome: "140", commit: "abc1234", reference: false },
      [...all("dom", (l) => (l === 200 ? { reached: false, atoms: { min: 150, mean: 160, max: 170 } } : {}))]);
    expect(text).toContain("Not the reference machine");
    expect(text).toContain("| dom | 200 | not reached: 160 (150–170) |");
    expect(text).toContain("a drawn-letter cap of **120**, drawn by **dom**");
  });
});
