import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, defaultMatterMaterial, matterMass, validContainment, type MatterAssembly, type MatterContainment, type NewAtom, type PropState, type FractureGate } from "../src/index.js";

const PROPS: PropPhysics = { density:{heading:1.2,image:2,link:.8,word:.8,crate:1.5},friction:.4,restitution:0,throwSpeedMax:1400,throwSpin:6,staticMarginPx:160,maxStaticBodies:300,maxDynamicProps:30,hitSpeedMin:150,jayRestSpeedPx:1,jaySamePlacePx:0.05 };
const PIECES: PiecePhysics = { maxPieces:60,zoneHalfW:260,zoneHalfH:120,zoneMovePx:80,attachSpeed:900,cohesionSpeed:450,minAreaPx2:120,maxSpinRadS:4,neighbourGapEm:1,kickMass:2,kickSpeed:700,kickLift:.35,kickReachPx:7,strikeRestitution:.2,strikeFriction:.6,hardLandingDropPx:270, loadCapacity:200, loadBreakSteps:6 };
const material={...defaultMatterMaterial(PROPS,PIECES),density:1,attachmentSpeed:100,attachmentFloorKg:.1,bondFloorKg:100,cohesionSpeed:1e6};
const atom=(key:string,x:number,y:number,w:number,h:number):NewAtom=>({key,x,y,w,h,material});
const cavity={x:158,y:100,w:84,h:72};
const walls=[atom("left",154,136,8,72),atom("right",246,136,8,72),atom("base",200,176,100,8)];
const contents=[atom("A",174,120,10,14),atom("B",200,128,10,14),atom("C",226,120,10,14)];
const policy=(n:number):MatterAssembly=>({propKind:"word",fracture:{mode:"release",count:n,threshold:{basis:"contact-attachment"}}});
const hit={from:{x:138,y:143},to:{x:155,y:143},v:{x:700,y:0},mass:1};
const scene=(closed=false) => {
  const p=createPhysics({level:buildLevel({platforms:[],solids:[],width:1000,height:1200,contentEmPx:16}),physics:PROPS,gravityPx:1200,rng:seededRng(18),pieces:PIECES});
  const shellAtoms=closed?[...walls,atom("lid",200,96,100,8)]:walls;
  const shell=p.addCompound(shellAtoms,undefined,{...policy(shellAtoms.length),geometry:"fixtures",bonds:[
    {a:"left",b:"base"},{a:"right",b:"base"},...(closed?[{a:"left",b:"lid"},{a:"right",b:"lid"}]:[]),
  ]})!;
  const cargo=contents.map((a)=>p.addCompound([a],undefined,policy(1))!);
  const relation:MatterContainment={shell,contents:cargo,cavity};
  expect(p.setContainments([relation])).toBe(true);
  const all=[...shellAtoms,...contents];
  const gate=(bodies:number,excluding?:string):FractureGate=>({admissible:new Set(all.filter((a)=>a.key!==excluding).map((a)=>a.key)),budget:{bodies,atoms:all.length}});
  // Use the same document-to-shell coordinate transform as the physics body.
  const local=(state:PropState,object:PropState)=> {
    const dx=object.x-state.x,dy=object.y-state.y,c=Math.cos(state.angle),s=Math.sin(state.angle);
    // The shell's body centre is the midpoint of its fixture bounds.
    return {x:200+dx*c+dy*s,y:(closed?136:140)-dx*s+dy*c};
  };
  const inCavity=()=>cargo.map((id)=>{
    const point=local(p.prop(shell),p.prop(id));
    return point.x>=cavity.x&&point.x<=cavity.x+cavity.w&&point.y>=cavity.y&&point.y<=cavity.y+cavity.h;
  });
  return {p,shell,cargo,relation,all,gate,inCavity};
};

describe("U3.4a real shell containment",()=>{
  it("notes its preview paths, which a p1 build drops (tools/gates/physics-preview.ts)",()=>{
    const {p}=scene();
    expect(p.previewPaths()).toContain("ww-preview-sim-containment");
  });
  it("validates actual cavity and cargo footprints rather than a tag or a guessed bounding box",()=>{
    expect(validContainment(cavity,walls,contents)).toBe(true);
    expect(validContainment(cavity,walls,[atom("outside",257,120,10,14)])).toBe(false);
    expect(validContainment(cavity,walls,[contents[0]!,{...contents[0]!,key:"overlap"}])).toBe(false);
    expect(validContainment(cavity,[...walls,atom("phantom",200,130,50,20)],contents)).toBe(false);
    expect(validContainment(cavity,[],contents)).toBe(false);
    expect(validContainment(cavity,walls.slice(0,2),contents)).toBe(false); // no base, only two sides
    expect(validContainment(cavity,[walls[0]!,walls[1]!,atom("gap-base",200,176,40,8)],contents)).toBe(false);
    expect(validContainment(cavity,[...walls,{...walls[0]!,key:"duplicate"}],contents)).toBe(false);
  });
  it("reserves the shell plus all independent cargo, preserves bonds and actual fixture mass",()=>{
    const {p,shell,cargo,all,gate}=scene();
    expect(p.takeAtom("left",gate(4))).toBe(false);
    expect(p.strike(hit,gate(3))).toMatchObject({hit:"piece",loose:null});
    expect(p.takeEvents()).toEqual([]);
    expect(p.strike(hit,gate(4,"B"))).toMatchObject({hit:"piece",loose:null});
    expect(p.takeEvents()).toEqual([]);
    const rects = new Map(all.map((a)=>[a.key,1]));
    const tiny = {...gate(4), rectsByAtom:rects,budget:{...gate(4).budget,rects:all.length-1}};
    expect(p.strike(hit,tiny)).toMatchObject({hit:"piece",loose:null});
    expect(p.takeEvents()).toEqual([]);
    expect(p.strike(hit,gate(4))).toMatchObject({hit:"piece",loose:shell});
    const events=p.takeEvents().filter((e)=>e.kind==="loose");
    expect(events).toHaveLength(4);
    expect(new Set(events.map((e)=>e.batch))).toEqual(new Set([shell]));
    expect(events.flatMap((e)=>e.atoms).sort()).toEqual(all.map((a)=>a.key).sort());
    expect(p.bonds(shell)).toHaveLength(2);
    expect(p.atoms(shell)).toHaveLength(3);
    expect(cargo.every((id)=>p.atoms(id).length===1)).toBe(true);
    expect(p.compounds().loose.reduce((sum,id)=>sum+p.mass(id),0)).toBeCloseTo(all.reduce((sum,a)=>sum+matterMass(a.w,a.h,a.material!),0));
    // Three real fixture surfaces; no line spans the open mouth.
    const surfaces = p.surfaces().filter((s)=>s.id===shell);
    expect(surfaces.map((s)=>s.fixture).sort()).toEqual(["base","left","right"]);
    expect(surfaces.some((s)=>s.edge[0]![0] < 200 && s.edge.at(-1)![0] > 200 && s.edge[0]![1] < 160)).toBe(false);
    expect(p.fixtureAt(shell,200,130)).toBe(false);
    expect(p.fixtureAt(shell,154,135)).toBe(true);
    expect(p.fixtureAt(shell,200,176)).toBe(true);
    expect(p.surfaces().filter((s)=>cargo.includes(s.id))).toHaveLength(3);
  });
  it("allows singleton cargo extraction but blocks the shell until the host reauthors its relation",()=>{
    const {p,shell,cargo,relation,gate}=scene();
    expect(p.takeAtom("A")).toBe(true);
    expect(p.strike(hit,gate(4))).toMatchObject({hit:"piece",loose:null});
    expect(p.takeEvents()).toEqual([]);
    expect(p.setContainments([{...relation,contents:cargo.slice(1)}])).toBe(true);
    expect(p.strike(hit,gate(3))).toMatchObject({hit:"piece",loose:shell});
    const events=p.takeEvents().filter((e)=>e.kind==="loose");
    expect(events.flatMap((e)=>e.atoms)).not.toContain("A");
  });
  it("does not duplicate cargo that was broken off individually before the shell",()=>{
    const {p,shell,cargo,gate}=scene();
    const first=p.strike({from:{x:174,y:105},to:{x:174,y:121},v:{x:0,y:700},mass:1},gate(1));
    expect(first).toMatchObject({hit:"piece",loose:cargo[0]});
    p.takeEvents();
    expect(p.strike(hit,gate(3))).toMatchObject({hit:"piece",loose:shell});
    const events=p.takeEvents().filter((e)=>e.kind==="loose");
    expect(events).toHaveLength(3);
    expect(events.flatMap((e)=>e.atoms)).not.toContain("A");
  });
  it("copies authored relations and rejects duplicate members or invalid geometry without losing the preceding valid registration",()=>{
    const {p,shell,cargo,relation,gate}=scene();
    const copied={...relation,contents:[...cargo],cavity:{...cavity}};
    expect(p.setContainments([copied])).toBe(true);
    copied.contents.pop();copied.cavity.x=0;
    expect(p.setContainments([copied])).toBe(false);
    expect(p.setContainments([{...relation,contents:[cargo[0]!,cargo[0]!]}])).toBe(false);
    expect(p.strike(hit,gate(4))).toMatchObject({hit:"piece",loose:shell});
    expect(p.takeEvents().filter((e)=>e.kind==="loose")).toHaveLength(4);
  });
  it("falls and settles inside the real shell; slow continuous tilting spills open cargo but retains closed cargo",()=>{
    const run=(closed:boolean)=>{
      const {p,shell,cargo,inCavity}=scene(closed);
      expect(p.strike(hit)).toMatchObject({hit:"piece",loose:shell});
      const origin=p.prop(shell);
      const start=cargo.map((id)=>p.prop(id).y);
      for(let i=0;i<90;i++){p.carry(shell,origin.x,origin.y,0);p.step();}
      expect(inCavity()).toEqual([true,true,true]);
      expect(cargo.every((id,i)=>p.prop(id).y>start[i]!+15)).toBe(true);
      // The shell rotates at a bounded rate; gravity and contact alone do the work.
      for(let i=0;i<180;i++){p.carry(shell,origin.x,origin.y,Math.min(Math.PI,i*Math.PI/150));p.step();}
      for(let i=0;i<90;i++){p.carry(shell,origin.x,origin.y,Math.PI);p.step();}
      return {inside:inCavity(),shell:p.prop(shell),cargo:cargo.map((id)=>p.prop(id)),ids:p.compounds().loose};
    };
    const open=run(false);
    expect(open.inside).toEqual([false,false,false]);
    expect(open.cargo.every((c)=>c.y>open.shell.y+80)).toBe(true);
    expect(run(false)).toEqual(open);
    expect(run(true).inside).toEqual([true,true,true]);
  });
});

describe("S1 planned containment replacement", () => {
  it("reuses side atoms at final-set capacity, refuses invalid cargo without losing sides, and retains the assembled shell", () => {
    const p=createPhysics({level:buildLevel({platforms:[],solids:[],width:1000,height:1200,contentEmPx:16}),physics:PROPS,gravityPx:1200,rng:seededRng(18),pieces:{...PIECES,maxPieces:6}});
    const shell={atoms:walls,assembly:{...policy(walls.length),geometry:"fixtures" as const,bonds:[{a:"left",b:"base"},{a:"right",b:"base"}]}};
    const cargo=contents.map(a=>({atoms:[a],assembly:policy(1)}));
    const read=(valid:boolean)=>p.activateMatter(plan=>{
      const sides=walls.map(a=>plan.addCompound([a])!);
      expect(sides.every(id=>id!==null)).toBe(true);
      expect(plan.contain(sides,shell,valid?cargo:[...cargo,{atoms:[atom("outside",500,500,10,10)],assembly:policy(1)}],cavity)).toBe(valid);
      expect(plan.compounds().attached).toHaveLength(valid?4:3);
    });
    expect(read(false)).toEqual({retained:0,removed:0,created:3});
    expect(read(false)).toEqual({retained:3,removed:0,created:0});
    expect(read(true)).toEqual({retained:0,removed:3,created:4});
    const id=p.matterAt("left")!.body;
    expect(p.matterAt("right")!.body).toBe(id);
    expect(read(true)).toEqual({retained:4,removed:0,created:0});
    expect(p.matterAt("left")!.body).toBe(id);
    expect(p.strike(hit,{admissible:new Set([...walls,...contents].map(a=>a.key)),budget:{bodies:3,atoms:6}})).toMatchObject({hit:"piece",loose:null});
    expect(p.strike(hit,{admissible:new Set([...walls,...contents].map(a=>a.key)),budget:{bodies:4,atoms:6}})).toMatchObject({hit:"piece",loose:id});
    expect(p.compounds().loose).toHaveLength(4);
  });
});
