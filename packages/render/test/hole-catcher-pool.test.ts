// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { createDocumentLayer } from "../src/document-layer.js";
import { createHoleCatcherPool, holePath, MAX_POOLED_HOLE_RECTS, validHoleRect } from "../src/hole-catcher-pool.js";

const a = { x: 5, y: 10, w: 6, h: 8 };
const b = { x: 25, y: 10, w: 7, h: 8 };
const setup = () => {
  const layer = createDocumentLayer(document, "pool-test");
  const pool = createHoleCatcherPool(layer);
  const svg = () => layer.root.querySelector("svg[data-ww-source-holes]");
  const path = () => svg()?.querySelector("path");
  return { layer, pool, svg, path };
};

describe("pooled source holes", () => {
  it("makes exact same-winding subpaths, not a union bounding box", () => {
    expect(holePath([a, b])).toBe("M 5 10 H 11 V 18 H 5 Z M 25 10 H 32 V 18 H 25 Z");
    expect(holePath([])).toBe("");
    expect(validHoleRect({ ...a, w: 0 })).toBe(false);
    expect(validHoleRect({ ...a, x: Infinity })).toBe(false);
    expect(validHoleRect({ ...a, x: Number.MAX_VALUE, w: Number.MAX_VALUE })).toBe(false);
  });

  it("lazily creates exactly two nodes, behind ordinary props, and removes the last hole", () => {
    const { layer, pool, svg, path } = setup();
    const prop = document.createElement("div");
    layer.root.appendChild(prop);
    expect(svg()).toBeNull();
    expect(pool.set(1, [a])).toBe(true);
    const created = svg();
    expect(layer.root.firstChild).toBe(created);
    expect(pool.set(2, [b])).toBe(true);
    expect(svg()).toBe(created);
    expect(path()?.getAttribute("d")).toBe(holePath([a, b]));
    expect(path()?.getAttribute("fill-rule")).toBe("nonzero");
    expect(path()?.getAttribute("fill")).toBe("transparent");
    expect((path() as SVGPathElement).style.pointerEvents).toBe("fill");
    expect((svg() as SVGSVGElement).style.pointerEvents).toBe("none");
    expect(pool.status()).toEqual({ pooledHoles: 2, pooledRects: 2, pooledNodes: 2 });
    pool.remove(1);
    expect(path()?.getAttribute("d")).toBe(holePath([b]));
    pool.remove(2);
    expect(svg()).toBeNull();
    expect(pool.status()).toEqual({ pooledHoles: 0, pooledRects: 0, pooledNodes: 0 });
    layer.destroy();
  });

  it("rejects overflow and invalid geometry without partial mutation", () => {
    const { layer, pool, path } = setup();
    expect(pool.set(1, Array.from({ length: MAX_POOLED_HOLE_RECTS }, () => a))).toBe(true);
    const before = path()?.getAttribute("d");
    expect(pool.remaining()).toBe(0);
    expect(pool.set(2, [b])).toBe(false);
    expect(pool.set(1, [{ ...a, h: NaN }])).toBe(false);
    expect(path()?.getAttribute("d")).toBe(before);
    expect(pool.status().pooledHoles).toBe(1);
    expect(pool.set(1, [a])).toBe(true);
    expect(pool.remaining()).toBe(MAX_POOLED_HOLE_RECTS - 1);
    pool.destroy();
    layer.destroy();
  });

  it("replaces all reflowed regions atomically, without transient double reservation", () => {
    const { layer, pool, path } = setup();
    const many = Array.from({ length: MAX_POOLED_HOLE_RECTS - 1 }, () => a);
    expect(pool.set(1, many)).toBe(true);
    expect(pool.set(2, [b])).toBe(true);
    expect(pool.replace(new Map([[1, [b]], [2, many]]))).toBe(true);
    expect(path()?.getAttribute("d")).toBe(holePath([b, ...many]));
    const before = path()?.getAttribute("d");
    expect(pool.replace(new Map([[1, many], [2, many]]))).toBe(false);
    expect(path()?.getAttribute("d")).toBe(before);
    pool.destroy();
    layer.destroy();
  });

  it("does not publish transient geometry during compound rollback", () => {
    const { layer, pool, svg, path } = setup();
    pool.set(1, [a]);
    pool.batch(() => {
      pool.set(2, [b]);
      expect(path()?.getAttribute("d")).toBe(holePath([a]));
      pool.remove(2);
      pool.batch(() => { pool.set(3, [b]); pool.remove(3); });
    });
    expect(path()?.getAttribute("d")).toBe(holePath([a]));
    expect(pool.status().pooledHoles).toBe(1);
    pool.batch(() => { pool.remove(1); pool.destroy(); });
    expect(svg()).toBeNull();
    expect(pool.set(4, [b])).toBe(false);
    pool.destroy();
    layer.destroy();
  });
});
