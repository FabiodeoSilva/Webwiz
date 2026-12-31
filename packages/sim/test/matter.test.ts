import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { attachmentStrength, bondMass, bondAxialSpeed, cohesionStrength, defaultMatterMaterial, matterMass, buildLevel, createPhysics, type MatterAssembly, type MatterMaterial, type NewAtom } from "../src/index.js";

// Inject independent fixture values; sim may only import content types.
const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 30, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05 };
const PIECES: PiecePhysics = { maxPieces: 60, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450,
  minAreaPx2: 720, neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7,
  strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6 };
const base = defaultMatterMaterial(PROPS, PIECES);
const material: MatterMaterial = { ...base, density: 3, attachmentFloorKg: 0, bondFloorKg: 0 };
const scene = () => createPhysics({
  level: buildLevel({ platforms: [], solids: [], width: 1000, height: 1000, contentEmPx: 16 }),
  physics: PROPS, gravityPx: 2200, rng: seededRng(42), pieces: PIECES,
});
const impact = { from: { x: 90, y: 100 }, to: { x: 115, y: 100 }, v: { x: 1000, y: 0 }, mass: 2 };

describe("universal matter material", () => {
  it("derives mass, attachment and bond strength from physical numbers alone", () => {
    const a = { mass: matterMass(32,32, material), h: 32, material: { ...material, attachmentSpeed: 10, cohesionSpeed: 8, axialSpeed: 50 } };
    const b = { mass: matterMass(32,16, material), h: 16, material: { ...material, attachmentSpeed: 20, cohesionSpeed: 4, axialSpeed: 20 } };
    expect(a.mass).toBe(3);
    expect(b.mass).toBe(1.5);
    expect(attachmentStrength(a)).toBe(30);
    expect(attachmentStrength(b)).toBe(30);
    expect(bondMass(a,b)).toBe(1.5);
    expect(cohesionStrength(a,b)).toBe(1.5 * 4 * 16);
    expect(bondAxialSpeed(a,b)).toBe(20);
    expect(cohesionStrength(b,a)).toBe(cohesionStrength(a,b));
  });
  it("shatters an arbitrary five-part two-dimensional object without source tags", () => {
    const p = scene();
    const atoms: NewAtom[] = Array.from({ length: 5 }, (_,i) => ({
      key: `a${i}`, x: 110 + 20 * (i % 3), y: 100 + 20 * Math.floor(i / 3),
      w: 20, h: 20, material: { ...material, density: 1 + i },
    }));
    const f: MatterAssembly = { fracture: { mode: "shatter", count: 5, threshold: { basis: "total-mass", speed: 8 } }, propKind: "crate" };
    expect(p.addCompound(atoms, undefined, f)).not.toBeNull();
    const gate = { admissible: new Set(atoms.map((a) => a.key)), budget: { bodies: 4, atoms: 5 } };
    expect(p.strike(impact, gate)).toMatchObject({ hit: "piece", loose: null });
    expect(p.takeEvents()).toEqual([]);
    expect(p.strike(impact, { ...gate, budget: { bodies: 5, atoms: 5 } }).hit).toBe("piece");
    const loose = p.takeEvents().filter((e) => e.kind === "loose");
    expect(loose).toHaveLength(5);
    expect(new Set(loose.map((e) => e.batch)).size).toBe(1);
    expect(loose.reduce((sum,e) => sum + p.mass(e.id), 0)).toBeCloseTo(atoms.reduce((sum,a) => sum + matterMass(a.w,a.h,a.material!), 0));
    for (const e of loose) {
      const a = atoms.find((a) => a.key === e.atoms[0])!;
      expect(p.mass(e.id)).toBeCloseTo(matterMass(a.w,a.h,a.material!));
      expect(p.prop(e.id).kind).toBe("crate"); // label is independent of material
    }
  });
  it("validates inputs and freezes caller-owned numeric records at admission", () => {
    const p = scene();
    const mutable = { ...material, density: 2 };
    const threshold = { basis: "total-mass" as const, speed: 10 };
    const assembly = { fracture: { mode: "shatter" as const, count: 1, threshold }, propKind: "heading" as const };
    const atom = { key: "a", x: 110, y: 100, w: 20, h: 20, material: mutable };
    expect(p.addCompound([{ ...atom, material: { ...mutable, density: -1 } }], undefined, assembly)).toBeNull();
    expect(p.addCompound([atom], undefined, { ...assembly, fracture: { ...assembly.fracture, count: 2 } })).toBeNull();
    expect(p.addCompound([atom], undefined, { ...assembly, fracture: { ...assembly.fracture, threshold: { basis: "total-mass", speed: NaN } } })).toBeNull();
    expect(p.pieceCount().atoms).toBe(0);
    const id = p.addCompound([atom], undefined, assembly)!;
    mutable.density = 400;
    threshold.speed = 100000;
    expect(p.strike(impact)).toMatchObject({ hit: "piece", loose: id });
    expect(p.mass(id)).toBeCloseTo(20 * 20 * 2 / 1024);
  });
});
