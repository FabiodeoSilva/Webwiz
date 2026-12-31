// P3 B3, borders and frames: a frame is one compound of its sides' segments, bonded along each
// side and at the corners where two sides meet (an authored graph, matter-graph.ts). These are the
// laws it needs, for any graph: a corner bond holds, hinges or lets go by its material, and a
// brittle material's crack runs on past a break (P3 B1's `crackCarry`), as on a rule's row.
import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, defaultMatterMaterial, type MatterBond, type MatterMaterial, type NewAtom, type MatterAssembly } from "../src/index.js";

const PROPS: PropPhysics = { density: { heading:1.2, image:2, link:0.8, word:0.8, crate:1.5 },
  friction:0.6,restitution:0,throwSpeedMax:1400,throwSpin:6,staticMarginPx:160,maxStaticBodies:300,maxDynamicProps:30,hitSpeedMin:150,jayRestSpeedPx:1,jaySamePlacePx:0.05 };
const PIECES: PiecePhysics = { maxPieces:60,zoneHalfW:260,zoneHalfH:120,zoneMovePx:80,attachSpeed:900,cohesionSpeed:450,minAreaPx2:720,
  neighbourGapEm:1,kickMass:2,kickSpeed:700,kickLift:0.35,kickReachPx:7,strikeRestitution:0.2,strikeFriction:0.6,hardLandingDropPx:270, loadCapacity:200, loadBreakSteps:6,
  hingeFriction:0.03, hingeLimit:(170*Math.PI)/180 };
const base: MatterMaterial = { ...defaultMatterMaterial(PROPS,PIECES), density:1, attachmentFloorKg:0, bondFloorKg:0, attachmentSpeed:1, cohesionSpeed:100000 };
const WOOD: MatterMaterial = { ...base, weldBreaksTo: "hinge" };
const GLASS: MatterMaterial = { ...base };
const a = (key:string,x:number,y:number,material:MatterMaterial):NewAtom => ({key,x,y,w:20,h:20,material});
const bond = (a:string,b:string,strength=1):MatterBond=>({a,b,strength});
const assembly=(bonds:readonly MatterBond[]):MatterAssembly=>({fracture:{mode:"progressive"},propKind:"word",bonds});
const scene=()=>createPhysics({level:buildLevel({platforms:[],solids:[],width:1000,height:1000,contentEmPx:16}),physics:PROPS,gravityPx:2200,rng:seededRng(42),pieces:PIECES});
const hit=(x:number,y:number,dir:1|-1,speed=1000)=>({from:{x:x-dir*30,y},to:{x,y},v:{x:dir*speed,y:0},mass:2});
const keys=(p:ReturnType<typeof scene>,id:number)=>p.atoms(id).map((q)=>q.key).sort();

/** A corner: a top side (T0, T1) and a right side (R0, R1) under T1's end, bonded at T1–R0. */
const corner = (material: MatterMaterial, cornerStrength: number) => {
  const p = scene();
  // The top is held to the page firmly; the right side's hold is the material's (weak), so a blow
  // cracks it off and its load goes to the corner.
  const held = { ...material, attachmentFloorKg: 1, attachmentSpeed: 1e6 };
  const atoms = [a("T0",100,100,held),a("T1",120,100,held),a("R0",120,120,material),a("R1",120,140,material)];
  const id = p.addCompound(atoms, undefined, assembly([bond("T0","T1"),bond("T1","R0",cornerStrength),bond("R0","R1")]))!;
  return { p, id };
};

describe("P3 B3: a frame's corners and cracks (graph laws)", () => {
  it("a strong corner holds: the struck side cracks off the page but hangs on its neighbour, still attached", () => {
    const { p, id } = corner(WOOD, 1);
    expect(p.strike(hit(120,140,-1))).toMatchObject({ hit:"piece", loose:null });
    expect(p.compounds().loose).toEqual([]);
    expect(keys(p,id)).toEqual(["R0","R1","T0","T1"]);
  });

  it("a weak corner of a hinge material breaks to a hinge at the corner: the side sags from it", () => {
    const { p } = corner(WOOD, 0.02);
    const r = p.strike(hit(120,140,-1));
    expect(r).toMatchObject({ hit:"piece" });
    const side = p.compounds().loose;
    expect(side).toHaveLength(1);
    expect(keys(p,side[0]!)).toEqual(["R0","R1"]);
    for (let i = 0; i < 3; i++) p.step();
    const h = p.hinge(side[0]!);
    expect(h, "it hangs from the corner").not.toBeNull();
    expect(h!.atom).toBe("R0");
    // The corner: where R0 met T1, at the top of the right side.
    expect(h!.x).toBeCloseTo(120, 0);
    expect(h!.y).toBeCloseTo(110, 0);
    // It sags: after a while it hangs below the corner, not fallen away.
    for (let i = 0; i < 120; i++) p.step();
    const box = p.prop(side[0]!)!;
    expect(Math.hypot(box.x - 120, box.y - 110)).toBeLessThan(40);
  });

  it("a weak corner of a brittle material (no hinge) lets go: the side falls free", () => {
    const { p } = corner(GLASS, 0.02);
    p.strike(hit(120,140,-1));
    const side = p.compounds().loose;
    expect(side).toHaveLength(1);
    for (let i = 0; i < 3; i++) p.step();
    expect(p.hinge(side[0]!)).toBeNull();
    for (let i = 0; i < 60; i++) p.step();
    expect(p.prop(side[0]!)!.y).toBeGreaterThan(300);
  });

  it("a brittle crack runs on along a side (crackCarry), as on a rule's row; with none it breaks once", () => {
    const cuts = (crackCarry: number) => {
      const p = scene();
      const m = { ...GLASS, cohesionSpeed: 2500, crackCarry };
      const atoms = Array.from({ length: 8 }, (_, i) => a(`S${i}`, 100 + 20 * i, 100, m));
      p.addCompound(atoms, undefined, assembly(atoms.slice(1).map((q, i) => bond(atoms[i]!.key, q.key))));
      p.strike(hit(100, 100, 1, 1400));
      return p.takeEvents().filter((e) => e.kind === "cut").length;
    };
    expect(cuts(0)).toBe(1);
    expect(cuts(0.6)).toBeGreaterThan(2);
  });
});
