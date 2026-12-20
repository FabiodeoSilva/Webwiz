// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { sourceOf } from "@webwiz/adapters";
import { CLASSIFIER_RULES, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING, LETTER_PIECE_PHYSICS } from "@webwiz/content";
import { LocalRoomAuthority } from "@webwiz/protocol";
import { createDocumentLayer } from "@webwiz/render";
import { buildLevel, createWorld } from "@webwiz/sim";
import { createProps } from "../lib/props";
import { paintBonds, paintTiles, measurePaint } from "../lib/paint-pieces";

const box = { x: 100, y: 100, w: 100, h: 90 };
const kick = { from: { x: 90, y: 145 }, to: { x: 110, y: 145 }, v: { x: 700, y: 0 }, mass: 2 };
const cleanup: (() => void)[] = [];
afterEach(() => { for (const f of cleanup.splice(0)) f(); vi.restoreAllMocks(); document.body.replaceChildren(); document.adoptedStyleSheets = []; });

const fixture = (side: boolean, enabled = true) => {
  const root = document.body.appendChild(document.createElement("article"));
  const el = root.appendChild(document.createElement("div"));
  if (side) el.textContent = "Live text";
  vi.spyOn(el, "getBoundingClientRect").mockReturnValue(new DOMRect(box.x, box.y, box.w, box.h));
  const css = { visibility: "visible", opacity: "1", transform: "none", clipPath: "none", filter: "none",
    boxShadow: "none", borderRadius: "0px", borderImageSource: "none", backgroundImage: "none", backgroundClip: "border-box",
    backgroundColor: "rgb(20, 80, 100)", borderTopWidth: "0px", borderRightWidth: "0px", borderBottomWidth: "0px",
    borderLeftWidth: side ? "4px" : "0px", borderLeftStyle: "solid", borderLeftColor: "rgb(20, 80, 100)", content: "none" } as CSSStyleDeclaration;
  vi.spyOn(window, "getComputedStyle").mockReturnValue(css);
  const surface = { ...box, w: side ? 4 : box.w, blockId: -1, source: sourceOf(el) };
  const newLevel = () => buildLevel({ platforms: [], solids: [surface], width: 1000, height: 1000, contentEmPx: 16 });
  const level = newLevel();
  const layer = createDocumentLayer(document, "paint-fracture");
  const props = createProps({ doc: document, page: null, win: window, root, layer, room: new LocalRoomAuthority().as("local"), rules: CLASSIFIER_RULES,
    physics: DEFAULT_PROP_PHYSICS, pieces: LETTER_PIECE_PHYSICS, paintFracture: enabled, imageOwner: () => el,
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
