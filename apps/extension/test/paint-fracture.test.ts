// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { boxSolids, rulesOf, sourceOf } from "@webwiz/adapters";
import { CLASSIFIER_RULES, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, LETTER_PIECE_PHYSICS } from "@webwiz/content";
import { LocalRoomAuthority } from "@webwiz/protocol";
import { createDocumentLayer } from "@webwiz/render";
import { buildLevel, createWorld } from "@webwiz/sim";
import { createProps } from "../lib/props";
import { isPaintSource } from "../lib/source";
import { createHoles } from "../lib/holes";
import { frameMaskPixels, frameMaskUrl } from "../lib/frame-mask";
import { inflateSync } from "node:zlib";
import { paintBonds, paintTiles, measurePaint } from "../lib/paint-pieces";

const box = { x: 100, y: 100, w: 100, h: 90 };
const kick = { from: { x: 90, y: 145 }, to: { x: 110, y: 145 }, v: { x: 700, y: 0 }, mass: 2 };
const cleanup: (() => void)[] = [];
afterEach(() => { for (const f of cleanup.splice(0)) f(); vi.restoreAllMocks(); document.body.replaceChildren(); document.adoptedStyleSheets = []; });

const fixture = (side: boolean, enabled = true, frame = false, structures = false, omitBottom = false) => {
  const root = document.body.appendChild(document.createElement("article"));
  const el = root.appendChild(document.createElement("div"));
  if (side) el.textContent = "Live text";
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue(new DOMRect(box.x, box.y, box.w, box.h));
  const css = { visibility: "visible", opacity: "1", transform: "none", clipPath: "none", filter: "none",
    boxShadow: "none", borderRadius: "0px", borderImageSource: "none", backgroundImage: "none", backgroundClip: "border-box",
    backgroundColor: "rgb(20, 80, 100)", borderTopWidth: frame ? "2px" : "0px", borderRightWidth: frame ? "4px" : "0px", borderBottomWidth: frame ? "2px" : "0px",
    borderTopStyle: "solid", borderRightStyle: "solid", borderBottomStyle: "solid", borderTopColor: "rgb(20, 80, 100)", borderRightColor: "rgb(20, 80, 100)", borderBottomColor: "rgb(20, 80, 100)",
    borderLeftWidth: side ? "4px" : "0px", borderLeftStyle: "solid", borderLeftColor: "rgb(20, 80, 100)", content: "none" } as CSSStyleDeclaration;
  vi.spyOn(window, "getComputedStyle").mockReturnValue(css);
  const surface = { ...box, w: side ? 4 : box.w, blockId: -1, source: sourceOf(el) };
  const frameGeometry = rulesOf(boxSolids({ left: box.x, top: box.y, right: box.x + box.w, bottom: box.y + box.h },
    { background: false, top: 2, right: 4, bottom: 2, left: 4 }, true, true));
  const newLevel = () => buildLevel({ platforms: frame ? [
    ...(omitBottom ? frameGeometry.platforms.slice(0,1) : frameGeometry.platforms).map((p) => ({ ...p, source: sourceOf(el) })),
    { kind: "line", x0: 105, x1: 195, y: 125, blockId: 0, charStart: 0, charEnd: 9 },
  ] : [], solids: frame ? frameGeometry.solids.map((s) => ({ ...s, source: sourceOf(el) })) : [surface], width: 1000, height: 1000, contentEmPx: 16 });
  const level = newLevel();
  const layer = createDocumentLayer(document, "paint-fracture");
  const props = createProps({ doc: document, page: null, win: window, root, layer, room: new LocalRoomAuthority().as("local"), rules: CLASSIFIER_RULES,
    physics: DEFAULT_PROP_PHYSICS, pieces: LETTER_PIECE_PHYSICS, paintFracture: enabled, paintFrames: () => frame, structureFrames: structures, imageOwner: () => el, ruleOwner: () => el,
    gravityPx: DEFAULT_TUNING.gravity, now: () => 0, healAfterS: () => 2, send: () => {}, refused: () => {}, held: () => {},
    rest: async () => ({ ok: true, data: { rev: 1 } }), restRefused: () => {} });
  const wizard = createWorld(level, DEFAULT_TUNING, { x: 60, y: 125 }).wizard;
  props.setLevel(level);
  props.step(wizard);
  props.readLiveZone();
  cleanup.push(() => { props.dispose(); layer.destroy(); });
  return { props, level, newLevel, root, el, layer, css };
};

describe("U3.1 painted solids", () => {
  it("partitions area exactly and authors only edge-adjacent bonds", () => {
    for (const kind of ["background", "top", "left"] as const) {
      const tiles = paintTiles(box, kind);
      expect(tiles).toHaveLength(kind === "background" ? 4 : 3);
      expect(tiles.reduce((a, b) => a + b.w * b.h, 0)).toBeCloseTo(box.w * box.h);
      const bonds = paintBonds(tiles.map((b, i) => ({ box: b, key: String(i) })));
      expect(bonds).toHaveLength(kind === "background" ? 4 : 2);
      expect(bonds.every((b) => b.spanPx! > 0)).toBe(true);
    }
  });
  it("cuts only the exact paint-owned solid, including after a rescan", () => {
    const level = buildLevel({ width: 1000, height: 1000, contentEmPx: 16,
      solids: [{ ...box, blockId: -1, source: 2 }, { ...box, blockId: -1, source: 3 },
        { ...box, w: 4, blockId: -1, source: 2 }],
      platforms: [{ x0: 100, x1: 200, y: 100, blockId: 0, charStart: 0, charEnd: 5, kind: "line", source: 2 },
        { x0: 100, x1: 200, y: 100, blockId: -1, charStart: 0, charEnd: 0, kind: "rule", source: 2 }] });
    level.addHole(1, [box], { source: 2, surface: "solid" });
    expect(level.solidsIn(90, 90, 210, 200).map((s) => s.id)).toEqual([1, 2]);
    expect(level.platforms.every((p) => !level.holed(p))).toBe(true);
    level.addHole(2, [box], { source: 2, surface: "rule" });
    expect(level.holed(level.platforms[0]!)).toBe(false);
    expect(level.holed(level.platforms[1]!)).toBe(true);
    level.removeHole(1);
    expect(level.solidsIn(90, 90, 210, 200)).toHaveLength(3);
  });
  for (const side of [true, false]) it(`fractures ${side ? "a border into thirds" : "a blank panel into four tiles"}, then restores it`, () => {
    const { props, level, newLevel, root, layer } = fixture(side);
    const before = root.cloneNode(true);
    const count = side ? 3 : 4;
    expect(props.status().pieces.live).toBe(count);
    expect(props.strike(kick).hit).toBe("piece");
    expect(props.status()).toMatchObject({ holes: { open: 1, pooledHoles: 0 }, pieces: { loose: count, freed: count } });
    expect(level.solidsIn(90, 90, 210, 200)).toEqual([]);
    const views = [...layer.root.querySelectorAll<HTMLElement>(".prop")];
    expect(views).toHaveLength(count);
    expect(views.every((v) => v.style.backgroundColor === "rgb(20, 80, 100)")).toBe(true);
    expect(root.isEqualNode(before)).toBe(true);
    const mask = [...document.adoptedStyleSheets[0]!.cssRules].map((r) => r.cssText).join("\n");
    expect(mask).toContain(side ? "border-image" : "clip-path");
    if (side) expect(mask).not.toContain("clip-path");
    const next = newLevel();
    props.setLevel(next);
    expect(props.status()).toMatchObject({ props: [], holes: { open: 0 } });
    expect(next.solidsIn(90, 90, 210, 200)).toHaveLength(1);
    expect(document.adoptedStyleSheets).toHaveLength(0);
    expect(root.isEqualNode(before)).toBe(true);
  });
  it("rejects mixed paint borders, stale owners and nonempty backgrounds", () => {
    const { el, css, level } = fixture(false);
    const solid = level.solids[0]!;
    expect(measurePaint(el, { ...solid, source: 98765 }, 0, 16)).toEqual([]);
    el.textContent = "Not an empty surface";
    expect(measurePaint(el, solid, 0, 16)).toEqual([]);
    el.textContent = "";
    const mixed = { ...css, borderLeftWidth: "4px", borderRightWidth: "4px" } as CSSStyleDeclaration;
    vi.mocked(window.getComputedStyle).mockReturnValue(mixed);
    expect(measurePaint(el, solid, 0, 16)).toEqual([]);
  });
  it("does not admit paint when the preview flag is disabled", () => {
    const { props, level } = fixture(false, false);
    expect(props.status().pieces.live).toBe(0);
    props.strike(kick);
    expect(props.status().holes.open).toBe(0);
    expect(level.solidsIn(90, 90, 210, 200)).toHaveLength(1);
  });
});

describe("U3.2 flat frames", () => {
  it("owns corner pixels exactly once and keeps the ordinary geometry unchanged", () => {
    const r = { left: 0, top: 0, right: 100, bottom: 80 };
    const drawn = { background: false, top: 2, right: 4, bottom: 6, left: 3 };
    const frame = boxSolids(r, drawn, true, true);
    expect(frame.reduce((sum, s) => sum + s.w * s.h, 0)).toBe(100 * 80 - 93 * 72);
    expect(frame[2]).toMatchObject({ x: 0, y: 2, w: 3, h: 72 });
    expect(frame[3]).toMatchObject({ x: 96, y: 2, w: 4, h: 72 });
    expect(boxSolids(r, drawn, true)[2]).toMatchObject({ y: 0, h: 80 });
  });
  it("encodes all 16 side masks as nine-slice PNG pixels without changing corner ownership", () => {
    const sides = ["top", "right", "bottom", "left"] as const;
    const owners = ["top", "top", "top", "left", null, "right", "bottom", "bottom", "bottom"];
    for (let mask = 0; mask < 16; mask++) {
      const removed = sides.filter((_, i) => (mask & (1 << i)) !== 0);
      const rgba = frameMaskPixels("rgb(20, 80, 100)", removed);
      for (const [i, owner] of owners.entries()) {
        expect([...rgba.slice(i * 4, i * 4 + 4)]).toEqual(owner !== null && !removed.includes(owner as typeof sides[number]) ? [20,80,100,255] : [0,0,0,0]);
      }
      const png = Buffer.from(frameMaskUrl("rgb(20, 80, 100)", removed).split(",")[1]!, "base64");
      expect(png.subarray(0, 8)).toEqual(Buffer.from([137,80,78,71,13,10,26,10]));
      expect(png.readUInt32BE(16)).toBe(3);
      expect(png.readUInt32BE(20)).toBe(3);
      const idat = png.indexOf("IDAT");
      const raw = inflateSync(png.subarray(idat + 4, idat + 4 + png.readUInt32BE(idat - 4)));
      expect([...raw]).toEqual(Array.from({length: 3}, (_, i) => [0, ...rgba.slice(i * 12, i * 12 + 12)]).flat());
    }
  });
  it("admits a complete solid/rule cohort, rejects wrong visual geometry and nonuniform paint", () => {
    const { el, css, level } = fixture(true, true, true);
    const atoms = measurePaint(el, level.solids[0]!, 0, 16, true);
    expect(atoms).toHaveLength(3);
    expect(atoms.every((a) => isPaintSource(a.source) && a.source.frame && a.source.collision === "solid")).toBe(true);
    const top = measurePaint(el, level.platforms[0]!, 0, 16, true);
    expect(top).toHaveLength(3);
    expect(top.every((a) => isPaintSource(a.source) && a.source.layer === "top" && a.source.collision === "rule")).toBe(true);
    expect(measurePaint(el, { ...level.solids[0]!, h: 90 }, 0, 16, true)).toEqual([]);
    vi.mocked(window.getComputedStyle).mockReturnValue({ ...css, borderRightColor: "rgb(40, 80, 100)" } as CSSStyleDeclaration);
    expect(measurePaint(el, level.platforms[0]!, 0, 16, true)).toEqual([]);
  });
  it("breaks a vertical side then a one-way horizontal side, preserving the other sides and inner text", () => {
    const { props, level, root, newLevel } = fixture(true, true, true);
    const before = root.cloneNode(true);
    expect(props.status().pieces.live).toBe(12);
    expect(props.strike(kick).hit).toBe("piece");
    expect(props.status().holes.open).toBe(1);
    expect(level.solidsIn(90, 90, 210, 200)).toHaveLength(1);
    expect(level.platforms.every((p) => !level.holed(p))).toBe(true);
    // Re-admit after the mask is installed (measured colors/widths stay original).
    props.readLiveZone();
    expect(props.status().pieces.live).toBe(9);
    const downward = { ...kick, from: { x: 150, y: 90 }, to: { x: 150, y: 110 }, v: { x: 0, y: 700 } };
    expect(props.strike(downward).hit).toBe("piece");
    expect(props.status()).toMatchObject({ holes: { open: 2 }, pieces: { loose: 6 } });
    expect(level.holed(level.platforms[0]!)).toBe(true);
    expect(level.holed(level.platforms[1]!)).toBe(false);
    expect(level.holed(level.platforms[2]!)).toBe(false);
    expect(level.solidsIn(90, 90, 210, 200)).toHaveLength(1);
    const mask = [...document.adoptedStyleSheets[0]!.cssRules].map((r) => r.cssText).join("\n");
    expect(mask).toContain(frameMaskUrl("rgb(20, 80, 100)", ["left", "top"]));
    expect(root.isEqualNode(before)).toBe(true);
    const next = newLevel();
    props.setLevel(next);
    expect(props.status().holes.open).toBe(0);
    expect(next.solidsIn(90, 90, 210, 200)).toHaveLength(2);
    expect(next.platforms.every((p) => !next.holed(p))).toBe(true);
    expect(document.adoptedStyleSheets).toHaveLength(0);
  });
});

it("restores a single frame side without restoring its still-detached neighbor", () => {
  const { el, level, layer } = fixture(true, true, true);
  const holes = createHoles({ doc: document, win: window, layer });
  cleanup.unshift(() => holes.dispose());
  holes.setLevel(level);
  const left = measurePaint(el, level.solids[0]!, 0, 16, true)[0]!.source;
  const top = measurePaint(el, level.platforms[0]!, 0, 16, true)[0]!.source;
  if (!isPaintSource(left) || !isPaintSource(top)) throw new Error("missing surfaces");
  const leftId = holes.openPaint(left)!;
  const topId = holes.openPaint(top)!;
  expect(leftId).not.toBeNull();
  expect(topId).not.toBeNull();
  expect(holes.openPaint(top)).toBeNull();
  holes.close(leftId);
  expect(level.solidsIn(90, 90, 210, 200)).toHaveLength(2);
  expect(level.holed(level.platforms[0]!)).toBe(true);
  const mask = [...document.adoptedStyleSheets[0]!.cssRules].map((r) => r.cssText).join("\n");
  expect(mask).toContain(frameMaskUrl("rgb(20, 80, 100)", ["top"]));
  holes.close(topId);
  expect(level.holed(level.platforms[0]!)).toBe(false);
  expect(document.adoptedStyleSheets).toHaveLength(0);
});

describe("U3.3 structural frame collapse", () => {
  const bottomHit = { ...kick, from: { x:150, y:200 }, to:{x:150,y:180}, v:{x:0,y:-700} };
  const rightHit = { ...kick, from: { x:210,y:145 }, to:{x:190,y:145}, v:{x:-700,y:0} };
  it("retains a beam after one upright breaks, then collapses it with the last upright after a zone rebuild", () => {
    const {props, level, root}=fixture(true,true,true,true);
    const original=root.cloneNode(true);
    expect(props.status().pieces.live).toBe(12);
    expect(props.strike(kick).hit).toBe("piece");
    expect(props.status()).toMatchObject({holes:{open:1},pieces:{loose:3}});
    expect(level.holed(level.platforms[0]!)).toBe(false);
    props.readLiveZone(); // first side is now an explicit owned mask, not presumed invisible
    expect(props.status().pieces.live).toBe(9);
    expect(props.strike(rightHit).hit).toBe("piece");
    expect(props.status()).toMatchObject({holes:{open:3},pieces:{loose:9}});
    expect(level.holed(level.platforms[0]!)).toBe(true);
    expect(level.holed(level.platforms[1]!)).toBe(false);
    expect(level.holed(level.platforms[2]!)).toBe(false);
    expect(level.solidsIn(90,90,210,200)).toHaveLength(0);
    expect(root.isEqualNode(original)).toBe(true);
  });
  it("refuses a base collapse if a single fragment would exceed the cap; publishes every side when allowed", () => {
    const {props, level, root, newLevel}=fixture(true,true,true,true);
    const original=root.cloneNode(true);
    props.setDrawnCap(11);
    expect(props.strike(bottomHit)).toMatchObject({hit:"piece",loose:null});
    expect(props.status()).toMatchObject({holes:{open:0},pieces:{loose:0,live:12}});
    expect(level.solidsIn(90,90,210,200)).toHaveLength(2);
    props.setDrawnCap(30);
    expect(props.strike(bottomHit).hit).toBe("piece");
    expect(props.status()).toMatchObject({holes:{open:4},pieces:{loose:12}});
    expect(level.platforms.map((p)=>level.holed(p))).toEqual([true,true,false]);
    expect(level.solidsIn(90,90,210,200)).toHaveLength(0);
    const mask=[...document.adoptedStyleSheets[0]!.cssRules].map((r)=>r.cssText).join("\n");
    expect(mask).toContain(frameMaskUrl("rgb(20, 80, 100)",["top","right","bottom","left"]));
    expect(root.isEqualNode(original)).toBe(true);
    const next=newLevel();props.setLevel(next);
    expect(props.status().holes.open).toBe(0);
    expect(next.solidsIn(90,90,210,200)).toHaveLength(2);
    expect(next.platforms.every((p)=>!next.holed(p))).toBe(true);
  });
  it("does not guess that an unmeasured support is destroyed",()=>{
    const {props,level}=fixture(true,true,true,true,true);
    expect(props.status().pieces.live).toBe(0);
    props.strike(kick);
    expect(props.status().holes.open).toBe(0);
    expect(level.solidsIn(90,90,210,200)).toHaveLength(2);
  });
});
