// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { sourceOf } from "@webwiz/adapters";
import { CLASSIFIER_RULES, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, LETTER_PIECE_PHYSICS, IMAGE_MATERIAL } from "@webwiz/content";
import { LocalRoomAuthority, seededRng } from "@webwiz/protocol";
import { createDocumentLayer } from "@webwiz/render";
import { buildLevel, createPhysics, createWorld, defaultMatterMaterial, type NewAtom } from "@webwiz/sim";
import { createProps } from "../lib/props";
import { imageTiles } from "../lib/image-pieces";
import { expectNoHoleRules } from "./support/hole-rules";

const SRC = "https://upload.wikimedia.org/wikipedia/commons/a/ab/Test.jpg";
const box = { x: 100, y: 100, w: 400, h: 300 };
const density = DEFAULT_PROP_PHYSICS.density.image;
const kick = { from: { x: 90, y: 150 }, to: { x: 110, y: 150 }, v: { x: 700, y: 0 }, mass: 2 };
const cleanup: (() => void)[] = [];
afterEach(() => { for (const f of cleanup.splice(0)) f(); vi.restoreAllMocks(); document.body.replaceChildren(); document.adoptedStyleSheets = []; });

const fixture = (enabled = true, two = false) => {
  const root = document.body.appendChild(document.createElement("article"));
  const img = root.appendChild(document.createElement("img"));
  img.src = SRC;
  Object.defineProperties(img, { complete: { value: true }, naturalWidth: { value: 800 }, naturalHeight: { value: 600 } });
  vi.spyOn(img, "getBoundingClientRect").mockReturnValue(new DOMRect(box.x, box.y, box.w, box.h));
  const style = { visibility: "visible", opacity: "1", transform: "none", clipPath: "none", filter: "none",
    boxShadow: "none", borderRadius: "0px", objectFit: "fill", borderTopWidth: "0px", borderRightWidth: "0px",
    borderBottomWidth: "0px", borderLeftWidth: "0px", paddingTop: "0px", paddingRight: "0px", paddingBottom: "0px", paddingLeft: "0px" } as CSSStyleDeclaration;
  vi.spyOn(window, "getComputedStyle").mockReturnValue(style);
  const secondBox = { ...box, y: 440 };
  const second = two ? root.appendChild(document.createElement("img")) : null;
  if (second) {
    second.src = SRC;
    Object.defineProperties(second, { complete: { value: true }, naturalWidth: { value: 800 }, naturalHeight: { value: 600 } });
    vi.spyOn(second, "getBoundingClientRect").mockReturnValue(new DOMRect(secondBox.x, secondBox.y, secondBox.w, secondBox.h));
  }
  const newLevel = () => buildLevel({ platforms: [], solids: [
    { ...box, blockId: -1, source: sourceOf(img) },
    ...(second ? [{ ...secondBox, blockId: -1, source: sourceOf(second) }] : []),
  ], width: 1000, height: 1000, contentEmPx: 16 });
  const level = newLevel();
  const layer = createDocumentLayer(document, "image-fracture-test");
  const props = createProps({ doc: document, page: null, win: window, root, layer, room: new LocalRoomAuthority().as("local"), rules: CLASSIFIER_RULES,
    physics: DEFAULT_PROP_PHYSICS, pieces: LETTER_PIECE_PHYSICS, physicalImages: enabled, imageFracture: enabled, imageOwner: (s) => s.source === sourceOf(img) ? img : second,
    gravityPx: DEFAULT_TUNING.gravity, now: () => 0, healAfterS: () => 2, send: () => {}, refused: () => {}, held: () => {},
    rest: async () => ({ ok: true, data: { rev: 1 } }), restRefused: () => {} });
  const wizard = createWorld(level, DEFAULT_TUNING, { x: 60, y: 125 }).wizard;
  props.setLevel(level);
  props.step(wizard);
  props.readLiveZone();
  cleanup.push(() => { props.dispose(); layer.destroy(); });
  return { props, level, newLevel, layer, root, img, wizard };
};

describe("P4.2 image fracture", () => {
  it("partitions visible area without gaps, scales grid by mass, and bounds tile count", () => {
    for (const b of [box, { ...box, w: 600, h: 500 }, { ...box, w: 1000, h: 1000 }]) {
      const tiles = imageTiles(b, density);
      expect([4,9,16]).toContain(tiles.length);
      expect(tiles.reduce((a,t) => a + t.box.w * t.box.h, 0)).toBeCloseTo(b.w * b.h);
      expect(tiles.every((t) => t.u >= 0 && t.v >= 0 && t.u + t.du <= 1.000001 && t.v + t.dv <= 1.000001)).toBe(true);
    }
    expect(imageTiles(box, density)).toHaveLength(4);
    expect(imageTiles({ ...box, w: 600, h: 500 }, density)).toHaveLength(9);
    expect(imageTiles({ ...box, w: 1000, h: 1000 }, density)).toHaveLength(16);
  });
  it("preserves image density in each loose body, and reserves an entire cohort before fracture", () => {
    const level = buildLevel({ platforms: [], solids: [{ ...box, blockId: -1 }], width: 1000, height: 1000, contentEmPx: 16 });
    const p = createPhysics({ level, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity, rng: seededRng(1), pieces: LETTER_PIECE_PHYSICS });
    const atoms: NewAtom[] = imageTiles(box, density).map((t) => ({ key: String(t.index), x: t.box.x + t.box.w / 2, y: t.box.y + t.box.h / 2, w: t.box.w, h: t.box.h, material: { ...defaultMatterMaterial(DEFAULT_PROP_PHYSICS, LETTER_PIECE_PHYSICS), density }, sourceSolid: 0 }));
    p.addCompound(atoms, undefined, { fracture: { mode: "shatter", count: atoms.length, threshold: { basis: "total-mass", speed: IMAGE_MATERIAL.fractureSpeed } }, propKind: "image" });
    const admissible = new Set(atoms.map((a) => a.key));
    expect(p.strike(kick, { admissible, budget: { bodies: 3, atoms: 4 } })).toMatchObject({ hit: "piece", loose: null });
    expect(p.takeEvents()).toEqual([]);
    expect(p.takeCapacityDemand()).toEqual({ bodies: 1, atoms: 0, rects: 0 });
    expect(p.takeCapacityDemand()).toBeNull();
    expect(p.strike(kick, { admissible: new Set<string>(), budget: { bodies: 0, atoms: 0 } })).toMatchObject({ hit: "piece", loose: null });
    expect(p.takeCapacityDemand()).toBeNull(); // refused source is not a capacity demand
    expect(p.strike({ ...kick, v: { x: 100, y: 0 } }, { admissible, budget: { bodies: 0, atoms: 0 } })).toMatchObject({ hit: "piece", loose: null });
    expect(p.takeCapacityDemand()).toBeNull(); // insufficient strike strength is not a demand
    expect(p.strike(kick, { admissible, budget: { bodies: 4, atoms: 4 } })).toMatchObject({ hit: "piece" });
    const events = p.takeEvents().filter((e) => e.kind === "loose");
    expect(events).toHaveLength(4);
    expect(new Set(events.map((e) => e.batch)).size).toBe(1);
    expect(events.reduce((sum,e) => sum + p.mass(e.id), 0)).toBeCloseTo(box.w * box.h * density / 1024);
  });
  it("publishes actual cropped textures, one real source hole, and restores the page on epoch change", () => {
    const { props, level, newLevel, layer, root } = fixture();
    const before = root.cloneNode(true);
    expect(props.status().pieces.live).toBe(4);
    expect(props.strike(kick).hit).toBe("piece");
    expect(props.status()).toMatchObject({ holes: { open: 1, hidden: 1 }, pieces: { loose: 4, freed: 4 } });
    expect(level.solidsIn(90,90,510,410)).toEqual([]);
    expect(props.status().props.every((p) => p.kind === "image" && p.look === "image" && p.size.w === 200 && p.size.h === 150)).toBe(true);
    const imgs = [...layer.root.querySelectorAll(".prop img")] as HTMLImageElement[];
    expect(imgs).toHaveLength(4);
    expect(imgs.every((i) => i.src === SRC && i.style.width === "400px" && i.style.height === "300px")).toBe(true);
    expect(new Set(imgs.map((i) => `${i.style.left},${i.style.top}`)).size).toBe(4);
    expect(root.isEqualNode(before)).toBe(true);
    const next = newLevel();
    props.setLevel(next);
    expect(props.status()).toMatchObject({ props: [], holes: { open: 0 } });
    expect(next.solidsIn(90,90,510,410)).toHaveLength(1);
    expectNoHoleRules();
    expect(root.isEqualNode(before)).toBe(true);
  });
  it("fracturing an image leaves unrelated coincident solids and text intact", () => {
    const { props, level, img } = fixture();
    level.addSolids([{ ...box, blockId: -1, source: sourceOf(document.body) }]);
    level.addPlatforms([{ x0: 100, x1: 500, y: 180, kind: "line", blockId: 0, charStart: 0, charEnd: 20 }]);
    expect(props.strike(kick).hit).toBe("piece");
    expect(props.status().holes.open).toBe(1);
    expect(level.solidsIn(90,90,510,410).map((solid) => solid.source)).toEqual([sourceOf(document.body)]);
    expect(level.solidsIn(90,90,510,410).some((solid) => solid.source === sourceOf(img))).toBe(false);
    expect(level.piecesOf(level.platforms[0]!)).toEqual([[100,500]]);
  });
  it("a full budget does not heal an airborne image cohort or its settled tiles spontaneously", () => {
    const { props, wizard } = fixture();
    props.setDrawnCap(4);
    props.strike(kick);
    expect(props.status()).toMatchObject({ holes: { open: 1 }, pieces: { loose: 4 } });
    for (let i=0;i<180;i++) props.step(wizard);
    expect(props.status()).toMatchObject({ holes: { open: 1 }, pieces: { loose: 4, healed: 0 } });
  });
  it("only real capacity pressure reclaims an entire settled image cohort, and only if the demand can fit", () => {
    const { props, wizard } = fixture(true, true);
    props.setDrawnCap(4);
    props.strike(kick);
    const original = props.status().props.map((p) => p.obj);
    expect(original).toHaveLength(4);
    // An active second image provides a real, independent fracture demand.
    const nextKick = { ...kick, from: { x: 90, y: 490 }, to: { x: 110, y: 490 } };
    wizard.y = 465;
    props.step(wizard);
    props.readLiveZone();
    expect(props.strike(nextKick)).toMatchObject({ hit: "piece", loose: null });
    expect(props.status().props.map((p) => p.obj)).toEqual(original); // flying cohort protected
    for (const [i,obj] of original.entries()) props.placePropAt(obj, 120 + i * 240, 900);
    for (let i=0;i<300;i++) props.step(wizard);
    expect(props.status().props.every((p) => p.phase === "resting")).toBe(true);
    props.readLiveZone();
    expect(props.strike({ ...nextKick, v: { x: 20, y: 0 } })).toMatchObject({ hit: "piece", loose: null });
    expect(props.status().props.map((p) => p.obj)).toEqual(original); // no fracture strength
    props.setDrawnCap(3);
    expect(props.strike(nextKick)).toMatchObject({ hit: "piece", loose: null });
    expect(props.status().props.map((p) => p.obj)).toEqual(original); // request impossible even after reclamation
    props.setDrawnCap(4);
    expect(props.strike(nextKick)).toMatchObject({ hit: "piece", loose: null });
    expect(props.status()).toMatchObject({ props: [], holes: { open: 0 }, pieces: { healed: 4 } });
    props.readLiveZone();
    expect(props.strike(nextKick)).toMatchObject({ hit: "piece" });
    expect(props.status()).toMatchObject({ holes: { open: 1 }, pieces: { loose: 4 } });
  });
  it("allows settled tiles to be grabbed and thrown locally, but not saved as whole images", () => {
    const { props, wizard, newLevel } = fixture();
    props.strike(kick);
    const objects = props.status().props;
    for (const [i,p] of objects.entries()) props.placePropAt(p.obj, 130 + i * 230, 900);
    for (let i = 0; i < 180; i++) props.step(wizard);
    const tile = props.status().props.find((p) => p.phase === "resting");
    expect(tile?.at).toBeTruthy();
    expect(props.grabAt(tile!.at!.x, tile!.at!.y)).toBe(tile!.obj);
    expect(props.holdsProp()).toBe(true);
    expect(props.heldItem()).toBeNull();
    props.setLevel(newLevel()); // holding any tile protects the full cohort
    expect(props.status()).toMatchObject({ holes: { open: 1 }, pieces: { loose: 4 } });
    props.press(wizard, { kind: "grab", at: null, aim: null });
    props.processActions();
    expect(props.status().props.find((p) => p.obj === tile!.obj)?.phase).toBe("flying");
    expect(props.heldItem()).toBeNull();
  });
  it("leaves ordinary image behavior alone when disabled", () => {
    const { props, level } = fixture(false);
    expect(props.status().pieces.live).toBe(0);
    props.strike(kick);
    expect(props.status().holes.open).toBe(0);
    expect(level.solidsIn(90,90,510,410)).toHaveLength(1);
  });
});
