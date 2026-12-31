import { describe, expect, it } from "vitest";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, defaultMatterMaterial, matterMass, type MatterBond, type MatterMaterial, type NewAtom, type MatterAssembly, type FractureGate } from "../src/index.js";

const PROPS: PropPhysics = { density: { heading:1.2, image:2, link:0.8, word:0.8, crate:1.5 },
  friction:0.6,restitution:0,throwSpeedMax:1400,throwSpin:6,staticMarginPx:160,maxStaticBodies:300,maxDynamicProps:30,hitSpeedMin:150,jayRestSpeedPx:1,jaySamePlacePx:0.05 };
const PIECES: PiecePhysics = { maxPieces:60,zoneHalfW:260,zoneHalfH:120,zoneMovePx:80,attachSpeed:900,cohesionSpeed:450,minAreaPx2:720,
  neighbourGapEm:1,kickMass:2,kickSpeed:700,kickLift:0.35,kickReachPx:7,strikeRestitution:0.2,strikeFriction:0.6,hardLandingDropPx:270, loadCapacity:200, loadBreakSteps:6 };
const base: MatterMaterial = { ...defaultMatterMaterial(PROPS,PIECES), density:1, attachmentFloorKg:0, bondFloorKg:0, attachmentSpeed:1, cohesionSpeed:100000, axialSpeed:50 };
const a = (key:string,x:number,y:number,material=base):NewAtom => ({key,x,y,w:20,h:20,material});
const bond = (a:string,b:string,strength=1):MatterBond=>({a,b,strength});
const assembly=(bonds:readonly MatterBond[]):MatterAssembly=>({fracture:{mode:"progressive"},propKind:"crate",bonds});
const scene=()=>createPhysics({level:buildLevel({platforms:[],solids:[],width:1000,height:1000,contentEmPx:16}),physics:PROPS,gravityPx:2200,rng:seededRng(42),pieces:PIECES});
const gate=(atoms:readonly NewAtom[],bodies:number):FractureGate=>({admissible:new Set(atoms.map((a)=>a.key)),budget:{bodies,atoms:atoms.length}});
const hit=(x:number,y:number,dir:1|-1)=>({from:{x:x-dir*30,y},to:{x,y},v:{x:dir*1000,y:0},mass:2});
const keys=(p:ReturnType<typeof scene>,id:number)=>p.atoms(id).map((a)=>a.key).sort();

describe("semantic matter identity", () => {
  it("refuses duplicate keys and overlapping source spans before creating any body", () => {
    const p=scene();
    const word={...a("word",100,100),sourceSpan:{block:"text:0",start:0,end:4}};
    const id=p.addCompound([word])!;
    expect(p.addCompound([a("word",300,300)])).toBeNull();
    expect(p.addCompound([{...a("letter",300,300),sourceSpan:{block:"text:0",start:1,end:2}}])).toBeNull();
    expect(p.addCompound([a("new",400,400),a("new",420,400)])).toBeNull();
    expect(p.compounds().attached).toEqual([id]);
    expect(p.matterAt("word")).toMatchObject({body:id,phase:"attached",sourceSpan:word.sourceSpan});
    p.removeCompound(id);
    expect(p.matterAt("word")).toBeNull();
    const reactivated=p.addCompound([{...word,x:180}])!;
    expect(p.matterAt("word")).toMatchObject({body:reactivated,x:180,phase:"attached",sourceSpan:word.sourceSpan});
  });

  it("preserves source identity through release, carry, throw and restoration", () => {
    const p=scene();
    const sourceSpan={block:"text:0",start:0,end:1};
    const atom={...a("glyph",100,100),sourceSpan};
    const id=p.addCompound([atom])!;
    sourceSpan.end=5; // admission owns its source record
    expect(p.strike(hit(100,100,1))).toMatchObject({hit:"piece",loose:id});
    expect(p.matterAt("glyph")).toMatchObject({body:id,phase:"dynamic",sourceSpan:{block:"text:0",start:0,end:1}});
    expect(p.addCompound([{...a("copy",300,300),sourceSpan:{block:"text:0",start:0,end:1}}])).toBeNull();
    p.carry(id,150,150);
    expect(p.matterAt("glyph")).toMatchObject({body:id,phase:"carried"});
    p.throwProp(id,300,0);
    expect(p.matterAt("glyph")).toMatchObject({body:id,phase:"dynamic"});
    p.removeProp(id);
    expect(p.matterAt("glyph")).toBeNull();
    expect(p.addCompound([{...atom,sourceSpan:{block:"text:0",start:0,end:1}}])).not.toBeNull();
  });
});

describe("U2 physical bond network",()=>{
  it("charges a shared mask once across a shattering cohort, including zero-cost paint masks", () => {
    const run = (cost: number, rects: number, grouped: boolean) => {
      const p = scene();
      const atoms = [a("a",100,100),a("b",120,100),a("c",140,100)];
      p.addCompound(atoms, undefined, { propKind: "word", fracture: { mode: "shatter", count: 3, threshold: { basis: "contact-attachment" } } });
      p.strike(hit(100,100,1), { ...gate(atoms,3), budget: { bodies: 3, atoms: 3, rects },
        rectsByAtom: new Map(atoms.map((a) => [a.key,cost])),
        ...(grouped ? { rectGroupByAtom: new Map(atoms.map((a) => [a.key,"shared"])) } : {}) });
      return p.takeEvents().filter((e) => e.kind === "loose").flatMap((e) => e.atoms).sort();
    };
    expect(run(1,0,true)).toEqual([]);
    expect(run(1,1,true)).toEqual(["a","b","c"]);
    expect(run(1,1,false)).toEqual([]);
    expect(run(0,0,true)).toEqual(["a","b","c"]);
    expect(run(0,0,false)).toEqual([]);
  });

  it("releases a 2D component intact when its sole page support cracks",()=>{
    const p=scene();
    const atoms=[a("top",100,100),a("bottom",100,120),a("side",120,120)];
    const id=p.addCompound(atoms,[true,false,false],assembly([bond("top","bottom"),bond("bottom","side")]))!;
    expect(p.strike(hit(100,100,1))).toMatchObject({hit:"piece",loose:id});
    expect(keys(p,id)).toEqual(["bottom","side","top"]);
    expect(p.bonds(id)).toHaveLength(2);
    expect(p.compounds().loose).toEqual([id]);
    expect(p.mass(id)).toBeCloseTo(atoms.reduce((s,a)=>s+matterMass(a.w,a.h,a.material!),0));
  });

  it("keeps a cyclic frame supported through the alternate route, then detaches the correct group after the second cut",()=>{
    const p=scene();
    const atoms=[a("A",100,100),a("B",140,100),a("C",140,140),a("D",100,140)];
    const edges=[bond("A","B",1e-6),bond("B","C"),bond("C","D"),bond("D","A",1e-6)];
    const id=p.addCompound(atoms,[true,false,false,false],assembly(edges))!;
    expect(p.strike(hit(140,100,-1))).toMatchObject({hit:"piece",loose:null});
    expect(p.takeEvents()).toEqual([{kind:"cut",a:"A",b:"B"}]);
    expect(p.bonds(id)).toHaveLength(3);
    expect(p.compounds().loose).toEqual([]);
    expect(keys(p,id)).toEqual(["A","B","C","D"]);
    expect(p.strike(hit(100,140,1),gate(atoms,0))).toMatchObject({hit:"piece",loose:null});
    expect(p.takeEvents()).toEqual([]);
    expect(p.bonds(id)).toHaveLength(3);
    expect(p.strike(hit(100,140,1),gate(atoms,1))).toMatchObject({hit:"piece",loose:id});
    expect(keys(p,id)).toEqual(["B","C","D"]);
    const attached=p.compounds().attached[0]!;
    expect(keys(p,attached)).toEqual(["A"]);
    expect(p.bonds(id)).toHaveLength(2);
    expect(p.mass(id)).toBeCloseTo(3*400/1024);
  });

  it("reserves all detached branches together before cutting a multi-support assembly",()=>{
    const p=scene();
    const atoms=[a("hub",140,100),a("north",140,60),a("south",140,140),a("anchor",180,100,{...base,attachmentSpeed:1e7})];
    const id=p.addCompound(atoms,[false,false,false,true],assembly([bond("hub","north",1e-6),bond("hub","south",1e-6),bond("hub","anchor")]))!;
    expect(p.strike(hit(140,100,1),gate(atoms,1))).toMatchObject({hit:"piece",loose:null});
    expect(p.takeEvents()).toEqual([]);
    expect(p.bonds(id)).toHaveLength(3);
    p.strike(hit(140,100,1),gate(atoms,2));
    const events=p.takeEvents(),loose=events.filter((e)=>e.kind==="loose");
    expect(loose).toHaveLength(2);
    expect(loose.flatMap((e)=>e.atoms).sort()).toEqual(["north","south"]);
    expect(loose.every((e)=>e.batch===id)).toBe(true);
    expect(keys(p,id)).toEqual(["anchor","hub"]);
    expect(p.bonds(id)).toHaveLength(1);
  });

  it("preflights extraction across independent compounds as one transaction", () => {
    const p = scene();
    const first = [a("support-a",70,100), a("cargo-a",110,100)];
    const second = [a("support-b",70,180), a("cargo-b",110,180)];
    const id1 = p.addCompound(first,[true,false],assembly([bond("support-a","cargo-a")]))!;
    const id2 = p.addCompound(second,[true,false],assembly([bond("support-b","cargo-b")]))!;
    const atoms = [...first,...second];
    expect(p.takeAtoms(["support-a","missing"],gate(atoms,2))).toBe(false);
    expect(p.takeAtoms(["support-a","support-b"],gate(atoms,1))).toBe(false);
    expect(p.takeEvents()).toEqual([]);
    expect(keys(p,id1)).toEqual(["cargo-a","support-a"]);
    expect(keys(p,id2)).toEqual(["cargo-b","support-b"]);
    expect(p.takeAtoms(["support-a","support-b"],gate(atoms,2))).toBe(true);
    expect(p.takeEvents().filter((e)=>e.kind==="loose").flatMap((e)=>e.atoms)).toEqual(["cargo-a","cargo-b"]);
  });

  it("takes out support only when all resulting loose components fit, then splits a loose vertical network on impact",()=>{
    const run=(bodies:number)=>{
      const p=scene();
      const atoms=[a("support",70,100),a("top",110,100),a("bottom",110,130)];
      const id=p.addCompound(atoms,[true,false,false],assembly([bond("support","top"),bond("top","bottom",1e-6)]))!;
      expect(p.takeAtom("support",gate(atoms,0))).toBe(false);
      expect(keys(p,id)).toEqual(["bottom","support","top"]);
      expect(p.takeAtom("support",gate(atoms,1))).toBe(true);
      expect(keys(p,id)).toEqual(["bottom","top"]);
      expect(p.compounds().loose).toEqual([id]);
      p.takeEvents();
      p.strike(hit(110,100,1));
      p.step(gate(atoms,bodies));
      const loose=p.compounds().loose;
      expect(loose.reduce((s,id)=>s+p.mass(id),0)).toBeCloseTo(800/1024);
      expect(loose.flatMap((id)=>keys(p,id)).sort()).toEqual(["bottom","top"]);
      return {loose,events:p.takeEvents(),bonds:loose.flatMap((id)=>p.bonds(id)),
        momentum:loose.reduce((sum,id)=>({x:sum.x+p.prop(id).vx*p.mass(id),y:sum.y+p.prop(id).vy*p.mass(id)}),{x:0,y:0}),
        poses:loose.flatMap((id)=>p.atoms(id)).sort((a,b)=>a.key.localeCompare(b.key))};
    };
    const blocked=run(0); expect(blocked.loose).toHaveLength(1); expect(blocked.events).toEqual([]); expect(blocked.bonds).toEqual([{a:"bottom",b:"top"}]);
    const broken=run(1);
    expect(broken.loose).toHaveLength(2);
    expect(broken.events.filter((e)=>e.kind==="split")).toHaveLength(1);
    expect(broken.bonds).toEqual([]);
    expect(broken.momentum.x).toBeCloseTo(blocked.momentum.x,6);
    expect(broken.momentum.y).toBeCloseTo(blocked.momentum.y,6);
    for (const [i,pose] of broken.poses.entries()) {
      expect(pose.x).toBeCloseTo(blocked.poses[i]!.x,6);
      expect(pose.y).toBeCloseTo(blocked.poses[i]!.y,6);
    }
  });

  it("sweeps fast thin projectiles across sensors, respecting a shared step budget", () => {
    const run = (bodies: number) => {
      const p=scene();
      const atoms=[{...a("first",111,100),w:2},{...a("second",111,200),w:2}];
      for(const target of atoms) p.addCompound([target],[true],assembly([]));
      for(const y of [100,200]) {
        const id=p.addProp({kind:"word",x:100,y,w:2,h:4})!;
        p.throwProp(id,1400,0);
      }
      p.step(gate(atoms,bodies));
      return p.takeEvents().filter((e)=>e.kind==="loose").flatMap((e)=>e.atoms).sort();
    };
    expect(run(0)).toEqual([]);
    expect(run(1)).toEqual(["first"]);
    expect(run(2)).toEqual(["first","second"]);
  });

  it("a thrown prop meeting the network must respect the step's admitted atoms and body budget",()=>{
    const run=(allowed:boolean)=>{
      const p=scene(), atoms=[a("target",200,100)];
      p.addCompound(atoms,[true],assembly([]));
      const thrown=p.addProp({kind:"word",x:125,y:100,w:20,h:20})!;
      p.throwProp(thrown,1100,0);
      const g=allowed?gate(atoms,1):{admissible:new Set<string>(),budget:{bodies:0,atoms:0}};
      for(let i=0;i<12;i++) p.step(g);
      return p.takeEvents().filter((e)=>e.kind==="loose");
    };
    expect(run(true)).toHaveLength(1);
    expect(run(false)).toEqual([]);
  });

  it("rejects malformed/disconnected topology, freezes caller-owned bonds, and keeps authored order deterministic",()=>{
    const p=scene(), atoms=[a("a",100,100),a("b",120,100),a("c",120,120)];
    for(const invalid of [[bond("a","b")],[bond("a","a"),bond("a","c")],[bond("a","b"),bond("b","a"),bond("b","c")],[bond("a","missing"),bond("b","c")],[bond("a","b",0),bond("b","c")]]) {
      expect(p.addCompound(atoms,undefined,assembly(invalid))).toBeNull();
    }
    expect(p.addCompound(atoms,[false,false,false],assembly([bond("a","b"),bond("b","c")]))).toBeNull();
    expect(p.compounds().attached).toEqual([]);
    const edges=[{a:"a",b:"b",strength:1e-6},{a:"b",b:"c",strength:1}];
    const id=p.addCompound(atoms,[true,false,false],assembly(edges))!;
    edges[0]!.strength=1e9;edges.pop();
    expect(p.bonds(id)).toEqual([{a:"a",b:"b"},{a:"b",b:"c"}]);
    const run=(reverse:boolean)=>{
      const p=scene(), records=reverse?[...atoms].reverse():atoms;
      const e=[bond("a","b",1e-6),bond("b","c")];
      p.addCompound(records,records.map((a)=>a.key==="a"),assembly(reverse?[...e].reverse():e));
      p.strike(hit(120,100,-1));
      return {events:p.takeEvents(),loose:p.compounds().loose,parts:p.compounds().loose.map((id)=>keys(p,id))};
    };
    expect(run(true)).toEqual(run(false));
  });
});

describe("S1 sparse activation planning", () => {
  it("retains unchanged body IDs and changes only the active-set delta", () => {
    const p=scene();
    const A=a("A",100,100), B=a("B",200,100), C=a("C",300,100);
    const read=(atoms: readonly NewAtom[])=>p.activateMatter(plan=>{
      for (const atom of atoms) expect(plan.addCompound([atom])).not.toBeNull();
    });
    expect(read([A,B])).toEqual({retained:0,removed:0,created:2});
    const first=p.matterAt("A")!.body, second=p.matterAt("B")!.body;
    expect(read([B,C])).toEqual({retained:1,removed:1,created:1});
    expect(p.matterAt("A")).toBeNull();
    expect(p.matterAt("B")!.body).toBe(second);
    expect(read([B,C])).toEqual({retained:2,removed:0,created:0});
    expect(read([{...B,x:220},C])).toEqual({retained:1,removed:1,created:1});
    expect(p.matterAt("B")).toMatchObject({x:220});
    expect(p.matterAt("B")!.body).not.toBe(second);
    expect(read([A])).toEqual({retained:0,removed:2,created:1});
    expect(p.matterAt("A")!.body).not.toBe(first);
  });

  it("retains cracked attachments and never reactivates detached source coverage", () => {
    const p=scene();
    const A={...a("A",100,100),sourceSpan:{block:"t",start:0,end:1}};
    const B={...a("B",120,100),sourceSpan:{block:"t",start:1,end:2}};
    const read=()=>p.activateMatter(plan=>{expect(plan.addCompound([A,B],[false,true])).not.toBeNull();});
    read();
    const id=p.matterAt("A")!.body;
    expect(p.matterAt("A")!.phase).toBe("suspended");
    expect(read()).toEqual({retained:1,removed:0,created:0});
    expect(p.matterAt("A")!.body).toBe(id);
    p.strike(hit(120,100,-1));
    expect(p.compounds().loose).toContain(id);
    const before=p.matterAt("A");
    expect(p.activateMatter(plan=>{
      expect(plan.addCompound([{...A,key:"duplicate"}])).toBeNull();
      expect(plan.addCompound([a("unrelated",400,400)])).not.toBeNull();
    })).toEqual({retained:0,removed:0,created:1});
    expect(p.matterAt("A")).toEqual(before);
  });

  it("does not touch real fixtures if measurement or plan construction throws", () => {
    const p=scene(), id=p.addCompound([a("original",100,100)])!;
    expect(()=>p.activateMatter(plan=>{
      expect(plan.addCompound([a("new",300,300)])).not.toBeNull();
      throw Error("measurement failed");
    })).toThrow("measurement failed");
    expect(p.compounds().attached).toEqual([id]);
    expect(p.matterAt("new")).toBeNull();
  });
});

describe("S2 ordinary matter identity",()=>{
  it("shares identity admission with attached and detached matter, including activation",()=>{
    const p=scene(), span={block:"article:0",start:0,end:4};
    const atom={...a("word",100,100),sourceSpan:span};
    const ordinary={kind:"word" as const,x:100,y:100,w:20,h:20,matter:{key:"prop:1",sourceSpan:span}};
    const attached=p.addCompound([atom])!;
    expect(p.addProp(ordinary)).toBeNull();
    expect(p.takeAtoms(["word"])).toBe(true);
    expect(p.matterAt("word")).toBeNull();
    const id=p.addProp(ordinary)!;
    expect(id).not.toBe(attached);
    expect(p.matterAt("prop:1")).toMatchObject({body:id,phase:"carried",sourceSpan:span});
    expect(p.addProp({...ordinary,matter:{key:"other",sourceSpan:span}})).toBeNull();
    expect(p.addProp({...ordinary,matter:{key:"prop:1"}})).toBeNull();
    expect(p.addCompound([atom])).toBeNull();
    expect(p.activateMatter(plan=>{expect(plan.addCompound([atom])).toBeNull();})).toEqual({retained:0,removed:0,created:0});
    p.throwProp(id,300,0);
    expect(p.matterAt("prop:1")).toMatchObject({body:id,phase:"dynamic"});
    p.removeProp(id);
    expect(p.matterAt("prop:1")).toBeNull();
    expect(p.addCompound([atom])).not.toBeNull();
  });
  it("owns ordinary source data by value and refuses overlap with a loose compound",()=>{
    const p=scene(), span={block:"article:0",start:0,end:1};
    const id=p.addProp({kind:"word",x:100,y:100,w:20,h:20,matter:{key:"carried",sourceSpan:span}})!;
    span.end=9;
    expect(p.matterAt("carried")?.sourceSpan?.end).toBe(1);
    p.removeProp(id);
    const atom={...a("glyph",100,100),sourceSpan:{block:"article:0",start:0,end:1}};
    const loose=p.addCompound([atom])!;
    expect(p.strike(hit(100,100,1))).toMatchObject({hit:"piece",loose});
    expect(p.addProp({kind:"word",x:300,y:100,w:20,h:20,matter:{key:"copy",sourceSpan:atom.sourceSpan}})).toBeNull();
    expect(p.compounds().loose).toEqual([loose]);
  });
});

it("a regrabbed solid fragment cannot impart hand-motion impulses to loose matter",()=>{
  const simulate=(sweep:boolean)=>{
    const p=scene();
    const atom=a("fragment",100,100);
    const id=p.addCompound([atom])!;
    expect(p.strike(hit(100,100,1))).toMatchObject({hit:"piece",loose:id});
    const other=p.addProp({kind:"word",x:200,y:100,w:20,h:20})!;
    p.placeProp(other,200,100);
    // Regrab a genuine loose compound, then pass its fixture through
    // another loose body. Its motion must match free fall in the control.
    for (const x of [180,200,220,240]) {
      p.carry(id,sweep?x:100,100);
      p.step();
    }
    expect(p.prop(id).mode).toBe("carried");
    return p.prop(other);
  };
  expect(simulate(true)).toEqual(simulate(false));
});

it("S2b extracts an entire image cohort but never a partial shatter assembly",()=>{
  const p=scene();
  const atoms=[0,1,2,3].map(i=>({...a(`tile:${i}`,100+i*20,100),sourceSpan:{block:"image:1",start:i,end:i+1}}));
  const assembly:MatterAssembly={propKind:"image",fracture:{mode:"shatter",count:4,threshold:{basis:"total-mass",speed:1}}};
  const id=p.addCompound(atoms,undefined,assembly)!;
  const whole={kind:"image" as const,x:130,y:100,w:80,h:20,matter:{key:"whole",sourceSpan:{block:"image:1",start:0,end:16}}};
  expect(p.takeAtoms(["tile:0"])).toBe(false);
  expect(p.compounds().attached).toEqual([id]);
  expect(p.addProp(whole)).toBeNull();
  expect(p.takeAtoms(atoms.map(a=>a.key))).toBe(true);
  expect(p.compounds().attached).toEqual([]);
  const carried=p.addProp(whole)!;
  expect(p.matterAt("whole")).toMatchObject({body:carried,phase:"carried"});
  expect(p.addCompound(atoms,undefined,assembly)).toBeNull();
  expect(p.addCompound([{...a("new-grid",200,100),sourceSpan:{block:"image:1",start:15,end:16}}])).toBeNull();
  p.removeProp(carried);
  expect(p.addCompound(atoms,undefined,assembly)).not.toBeNull();
});
