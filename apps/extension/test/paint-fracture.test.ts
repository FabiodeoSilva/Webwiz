// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { boxSolids, readPage, rulesOf, sourceOf } from "@webwiz/adapters";
import { CLASSIFIER_RULES, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, LETTER_PIECE_PHYSICS } from "@webwiz/content";
import { blockRef, LocalRoomAuthority } from "@webwiz/protocol";
import { createDocumentLayer } from "@webwiz/render";
import * as renderModule from "@webwiz/render";
import { buildLevel, createWorld } from "@webwiz/sim";
import { createProps } from "../lib/props";
import { isPaintSource } from "../lib/source";
import { createHoles } from "../lib/holes";
import * as holesModule from "../lib/holes";
import { frameMaskPixels, frameMaskUrl } from "../lib/frame-mask";
import { inflateSync } from "node:zlib";
import { paintBonds, paintTiles, measurePaint } from "../lib/paint-pieces";
import { expectNoHoleRules } from "./support/hole-rules";

const box = { x: 100, y: 100, w: 100, h: 90 };
const kick = { from: { x: 90, y: 145 }, to: { x: 110, y: 145 }, v: { x: 700, y: 0 }, mass: 2 };
const cleanup: (() => void)[] = [];
afterEach(() => { for (const f of cleanup.splice(0)) f(); vi.restoreAllMocks(); vi.unstubAllGlobals(); document.body.replaceChildren(); document.adoptedStyleSheets = []; });

const fixture = (side: boolean, enabled = true, frame = false, structures = false, omitBottom = false, containment = false, openTop = false) => {
  const root = document.body.appendChild(document.createElement("article"));
  const el = root.appendChild(document.createElement(containment ? "p" : "div"));
  if (side) el.textContent = containment ? "AbC" : "Live text";
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue(new DOMRect(box.x, box.y, box.w, box.h));
  const css = { visibility: "visible", opacity: "1", transform: "none", clipPath: "none", filter: "none",
    boxShadow: "none", borderRadius: "0px", borderImageSource: "none", backgroundImage: "none", backgroundClip: "border-box",
    backgroundColor: containment ? "rgba(0, 0, 0, 0)" : "rgb(20, 80, 100)", borderTopWidth: frame && !openTop ? "2px" : "0px", borderRightWidth: frame ? "4px" : "0px", borderBottomWidth: frame ? "2px" : "0px",
    borderTopStyle: "solid", borderRightStyle: "solid", borderBottomStyle: "solid", borderTopColor: "rgb(20, 80, 100)", borderRightColor: "rgb(20, 80, 100)", borderBottomColor: "rgb(20, 80, 100)",
    textShadow: "none", textDecorationLine: "none", textTransform: "none", direction: "ltr", writingMode: "horizontal-tb",
    overflowX: "visible", overflowY: "visible", fontFamily: "Arial", fontSize: "16px", fontWeight: "400", fontStyle: "normal", color: "rgb(0, 0, 0)", letterSpacing: "normal",
    borderLeftWidth: side ? "4px" : "0px", borderLeftStyle: "solid", borderLeftColor: "rgb(20, 80, 100)", content: "none" } as CSSStyleDeclaration;
  vi.spyOn(window, "getComputedStyle").mockReturnValue(css);
  if (containment) {
    vi.stubGlobal("Highlight", class extends Set<Range> {});
    vi.stubGlobal("CSS", { highlights: new Map() });
    vi.spyOn(Range.prototype, "getClientRects").mockImplementation(function (this: Range) {
    const edges = [110, 121, 129, 140];
    const r = new DOMRect(edges[this.startOffset]!, 120, edges[this.endOffset]! - edges[this.startOffset]!, 16);
    return Object.assign([r], { item: (i: number) => i === 0 ? r : null });
    });
  }
  const ref = containment ? blockRef(readPage(root).blocks[0]!) : null;
  const surface = { ...box, w: side ? 4 : box.w, blockId: -1, source: sourceOf(el) };
  const frameGeometry = rulesOf(boxSolids({ left: box.x, top: box.y, right: box.x + box.w, bottom: box.y + box.h },
    { background: false, top: openTop ? 0 : 2, right: 4, bottom: 2, left: 4 }, true, true));
  const newLevel = () => buildLevel({ platforms: frame ? [
    ...(omitBottom ? frameGeometry.platforms.slice(0,1) : frameGeometry.platforms).map((p) => ({ ...p, source: sourceOf(el) })),
    { kind: "line", x0: containment ? 110 : 105, x1: containment ? 140 : 195, y: containment ? 136 : 125, blockId: 0, charStart: 0, charEnd: containment ? 3 : 9 },
  ] : [], solids: frame ? frameGeometry.solids.map((s) => ({ ...s, source: sourceOf(el) })) : [surface], width: 1000, height: 1000, contentEmPx: 16 });
  const level = newLevel();
  const layer = createDocumentLayer(document, "paint-fracture");
  const props = createProps({ doc: document, page: null, win: window, root, layer, room: new LocalRoomAuthority().as("local"), rules: CLASSIFIER_RULES,
    physics: DEFAULT_PROP_PHYSICS, pieces: LETTER_PIECE_PHYSICS, paintFracture: enabled, paintFrames: () => frame || side, structureFrames: structures, containmentFrames: containment, physicalLetters: containment, blockRefOf: () => ref, imageOwner: () => el, ruleOwner: () => el,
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
  // A one-sided border is a row of segments, as a rule is (P3 B3), each its own hole in the
  // element's nine-slice mask; a panel keeps its four tiles, one hole.
  for (const side of [true, false]) it(`fractures ${side ? "a border into segments" : "a blank panel into four tiles"}, then restores it`, () => {
    const { props, level, newLevel, root, layer } = fixture(side);
    const before = root.cloneNode(true);
    const count = 4;
    expect(props.status().pieces.live).toBe(count);
    expect(props.strike(kick).hit).toBe("piece");
    const freed = props.status().pieces.freed;
    expect(props.status()).toMatchObject({ holes: { open: side ? freed : 1, pooledHoles: 0 }, pieces: side ? {} : { loose: count, freed: count } });
    if (side) expect(freed).toBe(count);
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
    expectNoHoleRules();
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
  it("admits a frame's sides as segments, rejects wrong visual geometry and nonuniform paint", () => {
    const { el, css, level } = fixture(true, true, true);
    const atoms = measurePaint(el, level.solids[0]!, 0, 16, true);
    expect(atoms).toHaveLength(4);
    expect(atoms.every((a) => isPaintSource(a.source) && a.source.frame && a.source.collision === "solid" && a.source.segment?.grid.down === 4)).toBe(true);
    const top = measurePaint(el, level.platforms[0]!, 0, 16, true);
    expect(top).toHaveLength(4);
    expect(top.every((a) => isPaintSource(a.source) && a.source.layer === "top" && a.source.collision === "rule")).toBe(true);
    // The corners go to the horizontal sides' end segments; the vertical sides lie between them.
    expect(top[0]!.box).toMatchObject({ x: 100, y: 100, h: 2 });
    expect(top[3]!.box.x + top[3]!.box.w).toBeCloseTo(200);
    expect(atoms[0]!.box).toMatchObject({ x: 100, y: 102, w: 4 });
    expect(measurePaint(el, { ...level.solids[0]!, h: 90 }, 0, 16, true)).toEqual([]);
    vi.mocked(window.getComputedStyle).mockReturnValue({ ...css, borderRightColor: "rgb(40, 80, 100)" } as CSSStyleDeclaration);
    expect(measurePaint(el, level.platforms[0]!, 0, 16, true)).toEqual([]);
  });
  // Where it breaks, by material and thickness, is frames-matter.test.ts; here, the page's side of it.
  it("is one compound held by the page: what a kick frees leaves the page as matter, masked segment by segment, and restores", () => {
    const { props, root, newLevel } = fixture(true, true, true);
    const before = root.cloneNode(true);
    expect(props.status().pieces.live).toBe(16);
    expect(props.strike(kick).hit).toBe("piece");
    const status = props.status();
    // What left the page left as matter; the rest stays page, its segments still live.
    expect(status.holes.open).toBe(status.pieces.freed);
    expect(status.pieces.freed).toBeGreaterThan(0);
    const left = status.holes.boxes.filter((b) => b.x === 100 && b.w === 4);
    expect(left.length).toBeGreaterThan(0);
    const mask = [...document.adoptedStyleSheets[0]!.cssRules].map((r) => r.cssText).join("\n");
    expect(mask).toContain("border-image");
    expect(root.isEqualNode(before)).toBe(true);
    const next = newLevel();
    props.setLevel(next);
    expect(props.status().holes.open).toBe(0);
    expect(next.solidsIn(90, 90, 210, 200)).toHaveLength(2);
    expect(next.platforms.every((p) => !next.holed(p))).toBe(true);
    expectNoHoleRules();
    expect(root.isEqualNode(before)).toBe(true);
  });
});

it("a frame segment's hole cuts only its span; closing it leaves its still-detached neighbours", () => {
  const { el, level, layer } = fixture(true, true, true);
  const holes = createHoles({ doc: document, win: window, layer });
  cleanup.unshift(() => holes.dispose());
  holes.setLevel(level);
  const left = measurePaint(el, level.solids[0]!, 0, 16, true);
  const top = measurePaint(el, level.platforms[0]!, 0, 16, true);
  const [l0, l1] = left.map((w) => w.source);
  const [t0] = top.map((w) => w.source);
  if (!isPaintSource(l0!) || !isPaintSource(l1!) || !isPaintSource(t0!)) throw new Error("missing surfaces");
  expect(holes.openPaint(l0)).toBeNull(); // a segment opens with its own rect, never the whole side
  const a = holes.openPaint(l0, [left[0]!.box])!;
  const b = holes.openPaint(l1, [left[1]!.box])!;
  const c = holes.openPaint(t0, [top[0]!.box])!;
  expect([a, b, c].every((id) => id !== null)).toBe(true);
  expect(holes.openPaint(l0, [left[0]!.box])).toBeNull();
  // The left side's collider keeps its two lower segments; the top is cut in its first span only.
  expect(level.solidsIn(99, 150, 105, 190).length).toBeGreaterThan(0);
  expect(level.solidsIn(99, 103, 105, 140)).toHaveLength(0);
  expect(level.holed(level.platforms[0]!)).toBe(true);
  expect(level.holed(level.platforms[1]!)).toBe(false);
  const mask = () => [...document.adoptedStyleSheets[0]!.cssRules].map((r) => r.cssText).join("\n");
  const grid = { across: 4, down: 4 };
  expect(mask()).toContain(frameMaskUrl("rgb(20, 80, 100)", [{ layer: "left", index: 0 }, { layer: "left", index: 1 }, { layer: "top", index: 0 }], grid));
  holes.close(a);
  expect(mask()).toContain(frameMaskUrl("rgb(20, 80, 100)", [{ layer: "left", index: 1 }, { layer: "top", index: 0 }], grid));
  holes.close(b);
  holes.close(c);
  expect(level.solidsIn(90, 90, 210, 200)).toHaveLength(2);
  expectNoHoleRules();
});

it("a frame's mask is one pixel per segment: the corners in the horizontal sides, the middle never painted", () => {
  const grid = { across: 4, down: 3 };
  const px = frameMaskPixels("rgb(1, 2, 3)", [{ layer: "top", index: 0 }, { layer: "left", index: 2 }], grid);
  expect(px).toHaveLength(6 * 5 * 4);
  const alpha = (x: number, y: number) => px[(y * 6 + x) * 4 + 3];
  expect([alpha(0, 0), alpha(1, 0), alpha(2, 0)]).toEqual([0, 0, 255]); // top's first segment owns its corner
  expect([alpha(5, 0), alpha(5, 4), alpha(0, 4)]).toEqual([255, 255, 255]);
  expect([alpha(0, 1), alpha(0, 3), alpha(5, 3)]).toEqual([255, 0, 255]);
  expect(alpha(2, 2)).toBe(0);
  const png = Buffer.from(frameMaskUrl("rgb(1, 2, 3)", [], grid).split(",")[1]!, "base64");
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([6, 5]);
  // The 3 × 3 mask is the 1 × 1 grid, unchanged.
  expect(frameMaskPixels("rgb(1, 2, 3)", ["left"])).toEqual(frameMaskPixels("rgb(1, 2, 3)", [{ layer: "left", index: 0 }], { across: 1, down: 1 }));
  expect(() => frameMaskPixels("rgb(1, 2, 3)", [], { across: 17, down: 1 })).toThrow();
});

describe("U3.3 frames without a support network (P3 B3)", () => {
  const bottomHit = { ...kick, from: { x:150, y:200 }, to:{x:150,y:180}, v:{x:0,y:-700} };
  it("a frame over the drawn cap is refused whole: nothing leaves the page", () => {
    const {props, level, root}=fixture(true,true,true,true);
    const original=root.cloneNode(true);
    props.setDrawnCap(0);
    expect(props.strike(bottomHit)).toMatchObject({hit:"piece",loose:null});
    expect(props.status()).toMatchObject({holes:{open:0},pieces:{loose:0,live:16}});
    expect(level.solidsIn(90,90,210,200)).toHaveLength(2);
    expect(root.isEqualNode(original)).toBe(true);
  });
  it("a frame missing a measured side is not admitted (no speculative collapse)",()=>{
    const {props,level}=fixture(true,true,true,true,true);
    expect(props.status().pieces.live).toBe(0);
    props.strike(kick);
    expect(props.status().holes.open).toBe(0);
    expect(level.solidsIn(90,90,210,200)).toHaveLength(2);
  });
});

describe("U3.4b real source containment", () => {
  for (const open of [true,false]) it(`publishes a ${open ? "three" : "four"}-sided shell and independent measured glyphs in one batch, then restores them`, () => {
    const { props, level, root, newLevel, layer } = fixture(true,true,true,true,false,true,open);
    const original = root.cloneNode(true);
    const sides = open ? 3 : 4;
    const segments = sides * 4; // four segments a side (P3 B3), as for rules
    const total = segments + 3;
    expect(props.status().pieces.live).toBe(total);
    props.setDrawnCap(total-1);
    expect(props.strike(kick)).toMatchObject({hit:"piece",loose:null});
    expect(props.status()).toMatchObject({holes:{open:0},pieces:{loose:0}});
    props.setDrawnCap(30);
    expect(props.strike(kick).hit).toBe("piece");
    const status = props.status();
    expect(status).toMatchObject({holes:{open:segments+3},pieces:{loose:4,freed:total}});
    expect(status.props.map((p)=>p.atoms).sort((a,b)=>a-b)).toEqual([1,1,1,segments]);
    expect(status.props.filter((p)=>p.chars===1)).toHaveLength(3);
    expect(layer.root.querySelectorAll(".prop")).toHaveLength(total);
    expect(level.solidsIn(90,90,210,200)).toEqual([]);
    expect(level.platforms.every((p)=>level.holed(p))).toBe(true);
    expect(root.isEqualNode(original)).toBe(true);
    props.setLevel(newLevel());
    expect(props.status()).toMatchObject({holes:{open:0},props:[]});
    expect(root.isEqualNode(original)).toBe(true);
    expectNoHoleRules();
  });
  it("rejects a stale source before releasing a shell, and falls back when not all glyphs are verified", () => {
    const { props, el, newLevel } = fixture(true,true,true,true,false,true);
    el.textContent = "Ab!";
    expect(props.strike(kick)).toMatchObject({hit:"piece",loose:null});
    expect(props.status().holes.open).toBe(0);
    props.textChanged();
    props.setLevel(newLevel());
    props.readLiveZone();
    expect(props.strike(kick).hit).toBe("piece");
    // The frame alone, as matter: what it frees, segment by segment.
    const { holes, pieces } = props.status();
    expect(pieces.freed).toBeGreaterThan(0);
    expect(holes.open).toBe(pieces.freed);
    expect(holes.textChars).toEqual([]);
  });
});

it("U3.4b rolls back paint and text masks when the final glyph publication is refused", () => {
  const make = holesModule.createHoles;
  vi.spyOn(holesModule, "createHoles").mockImplementation((options) => {
    const holes = make(options);
    const open = holes.openText;
    let remaining = 2;
    return { ...holes, openText: (ranges, rects) => remaining-- > 0 ? open(ranges, rects) : null };
  });
  const { props, level, root, layer } = fixture(true,true,true,true,false,true);
  const original = root.cloneNode(true);
  expect(props.strike(kick).hit).toBe("piece");
  expect(props.status()).toMatchObject({holes:{open:0},props:[],pieces:{loose:0,freed:0,aborted:4}});
  expect(level.solidsIn(90,90,210,200)).toHaveLength(2);
  expect(level.platforms.every((p)=>!level.holed(p))).toBe(true);
  expect(layer.root.querySelectorAll(".prop")).toHaveLength(0);
  expect(root.isEqualNode(original)).toBe(true);
  expectNoHoleRules();
});

it("U3.4c grabs only the physical shell, tilts with the pointer, keeps the tilt without mouse input, and releases", () => {
  const { props, level } = fixture(true,true,true,true,false,true,true);
  expect(props.strike(kick).hit).toBe("piece");
  const shell = props.status().props.find((p)=>p.atoms===12)!;
  expect(shell).toBeDefined();
  expect(props.placePropAt(shell.obj,500,300)).toBe(true);
  Object.defineProperty(document, "elementsFromPoint", { configurable:true, value:()=>[] });
  cleanup.push(()=>{ Reflect.deleteProperty(document,"elementsFromPoint"); });
  expect(props.preview(500,300,"character")).toBeNull(); // empty cavity
  const w = createWorld(level,DEFAULT_TUNING,{x:500,y:500}).wizard;
  props.press(w,{kind:"click",at:{x:452,y:300},grain:"character"});
  props.processActions();
  expect(props.status().props.find((p)=>p.obj===shell.obj)?.phase).toBe("carried");
  const middle={x:w.x+w.w/2,y:w.y+w.h/2};
  for(let i=0;i<40;i++) props.step(w,()=>({x:middle.x+80,y:middle.y}));
  let held=props.status().props.find((p)=>p.obj===shell.obj)!;
  expect(held.angle).toBeCloseTo(Math.PI/2,3);
  for(let i=0;i<10;i++) props.step(w,()=>null);
  held=props.status().props.find((p)=>p.obj===shell.obj)!;
  expect(held.angle).toBeCloseTo(Math.PI/2,3);
  props.press(w,{kind:"putDown"});
  props.processActions();
  const released=props.status().props.find((p)=>p.obj===shell.obj)!;
  expect(released.phase).toBe("flying");
  expect(released.angle).toBeCloseTo(Math.PI/2,3);
  expect(released.at).toEqual(held.at); // no teleport away from its independent contents
});

it("S2 rolls back a real paint fracture if a late view fails, then permits a fresh strike",()=>{
  const {props,level,layer}=fixture(true);
  const create=renderModule.createPropView;
  let count=0;
  const fault=vi.spyOn(renderModule,"createPropView").mockImplementation((...args)=>{
    if (++count===2) throw Error("injected view failure");
    return create(...args);
  });
  expect(props.strike(kick)).toMatchObject({hit:"piece",loose:null});
  expect(props.status()).toMatchObject({props:[],holes:{open:0},pieces:{loose:0,freed:0}});
  expect(layer.root.querySelectorAll(".prop")).toHaveLength(0);
  expect(level.solidsIn(90,90,210,200)).toHaveLength(1);
  fault.mockRestore();
  props.readLiveZone();
  expect(props.strike(kick).hit).toBe("piece");
  expect(props.status()).toMatchObject({holes:{open:4},pieces:{freed:4}});
});
