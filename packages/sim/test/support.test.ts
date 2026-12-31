import { describe, expect, it } from "vitest";
import type { PropPhysics, PiecePhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, defaultMatterMaterial, matterMass, planSupportLoss, validSupportNetwork, type SupportNetwork, type NewAtom, type FractureGate } from "../src/index.js";

const PROPS: PropPhysics = { density: { heading:1.2,image:2,link:0.8,word:0.8,crate:1.5 },
  friction:0.6,restitution:0,throwSpeedMax:1400,throwSpin:6,staticMarginPx:160,maxStaticBodies:300,maxDynamicProps:30,hitSpeedMin:150,jayRestSpeedPx:1,jaySamePlacePx:0.05 };
const PIECES: PiecePhysics = { maxPieces:60,zoneHalfW:260,zoneHalfH:120,zoneMovePx:80,attachSpeed:900,cohesionSpeed:450,minAreaPx2:120,
  neighbourGapEm:1,kickMass:2,kickSpeed:700,kickLift:0.35,kickReachPx:7,strikeRestitution:0.2,strikeFriction:0.6,hardLandingDropPx:270, loadCapacity:200, loadBreakSteps:6 };
const network: SupportNetwork = {
  nodes: [{ key:"base", compound:1, rooted:true }, {key:"left", compound:2, rooted:false},
    {key:"right", compound:3, rooted:false}, {key:"beam", compound:4, rooted:false}],
  bonds: [{a:"base",b:"left"},{a:"base",b:"right"},{a:"beam",b:"left"},{a:"beam",b:"right"}],
};
const present = (...keys: string[]) => new Set(keys.length ? keys : network.nodes.map((n)=>n.key));
const scene = () => {
  const p = createPhysics({level:buildLevel({platforms:[],solids:[],width:1000,height:1000,contentEmPx:16}),
    physics:PROPS, gravityPx:2200, rng:seededRng(2), pieces:PIECES});
  const material = {...defaultMatterMaterial(PROPS, PIECES), density:1, attachmentFloorKg:1, attachmentSpeed:100};
  const groups = [[100,200],[100,100],[200,100],[150,50]].map(([x,y],i):NewAtom[] => [0,1].map((j)=>({key:`${i}:${j}`,x:x!+j*12,y:y!,w:12,h:12,material})));
  const ids = groups.map((g)=>p.addCompound(g,undefined,{propKind:"word",fracture:{mode:"shatter",count:g.length,threshold:{basis:"contact-attachment"}}, bonds:[{a:g[0]!.key,b:g[1]!.key}]} )!);
  const graph = { ...network, nodes:network.nodes.map((n,i)=>({...n,compound:ids[i]!})) };
  expect(p.setSupportNetworks([graph])).toBe(true);
  const all = groups.flat();
  const gate = (bodies:number, excluded?:string):FractureGate => ({admissible:new Set(all.filter((a)=>a.key!==excluded).map((a)=>a.key)),budget:{bodies,atoms:all.length}});
  const hit = (x:number,y:number,speed=700) => ({from:{x:x-20,y},to:{x,y},v:{x:speed,y:0},mass:1});
  return {p,graph,all,ids,gate,hit};
};

describe("U3.3 support graph",()=>{
  it("keeps a beam through an alternate path, weakens its threshold, and collapses only newly unsupported nodes",()=>{
    expect(validSupportNetwork(network)).toBe(true);
    expect(planSupportLoss(network,present(),"beam")).toEqual({strength:1,collapse:[]});
    expect(planSupportLoss(network,present("base","right","beam"),"beam")).toEqual({strength:.5,collapse:[]});
    expect(planSupportLoss(network,present("base","right","beam"),"right")).toEqual({strength:.5,collapse:["beam"]});
    expect(planSupportLoss(network,present(),"base")).toEqual({strength:1,collapse:["beam","left","right"]});
    expect(planSupportLoss(network,present("beam","left"),"left")).toEqual({strength:.25,collapse:[]});
  });
  it("rejects duplicate, unrooted, and unknown topology",()=>{
    expect(validSupportNetwork({...network,bonds:[...network.bonds,{a:"beam",b:"missing"}]})).toBe(false);
    expect(validSupportNetwork({...network,bonds:[...network.bonds,{a:"left",b:"base"}]})).toBe(false);
    expect(validSupportNetwork({...network,nodes:network.nodes.map((n)=>({...n,rooted:false}))})).toBe(false);
    expect(validSupportNetwork({...network,bonds:[]})).toBe(false);
    expect(validSupportNetwork({...network,nodes:[...network.nodes,{key:"dup",rooted:true,compound:1}]})).toBe(false);
  });
  it("reserves all bodies and atom identities for a cascade before changing any physical state",()=>{
    const {p,all,gate,hit,ids}=scene();
    expect(p.takeAtom("0:0",gate(8))).toBe(false);
    expect(p.strike(hit(100,200),gate(7))).toMatchObject({hit:"piece",loose:null});
    expect(p.takeEvents()).toEqual([]);
    expect(p.compounds().attached).toEqual(ids);
    expect(p.strike(hit(100,200),gate(8,"3:0"))).toMatchObject({hit:"piece",loose:null});
    expect(p.takeEvents()).toEqual([]);
    expect(p.strike(hit(100,200),gate(8))).toMatchObject({hit:"piece",loose:ids[0]});
    const events=p.takeEvents().filter((e)=>e.kind==="loose");
    expect(events).toHaveLength(8);
    expect(new Set(events.map((e)=>e.batch)).size).toBe(1);
    expect(events.flatMap((e)=>e.atoms).sort()).toEqual(all.map((a)=>a.key).sort());
    expect(p.compounds().attached).toEqual([]);
    expect(p.compounds().loose.reduce((sum,id)=>sum+p.mass(id),0)).toBeCloseTo(all.reduce((sum,a)=>sum+matterMass(a.w,a.h,a.material!),0));
  });
  it("changes the actual strike threshold after losing one of two routes, without changing material or mass",()=>{
    const {p,hit,gate,ids}=scene();
    expect(p.strike(hit(150,50,60),gate(8))).toMatchObject({hit:"piece",loose:null});
    expect(p.takeEvents()).toEqual([]);
    expect(p.strike(hit(100,100),gate(8))).toMatchObject({hit:"piece",loose:ids[1]});
    expect(p.takeEvents().filter((e)=>e.kind==="loose")).toHaveLength(2);
    expect(p.strike(hit(150,50,60),gate(8))).toMatchObject({hit:"piece",loose:ids[3]});
    expect(p.takeEvents().filter((e)=>e.kind==="loose")).toHaveLength(2);
  });
  it("copies caller-owned support records and refuses invalid network changes",()=>{
    const {p,graph,gate,hit,ids}=scene();
    const nodes=graph.nodes.map((n)=>({...n}));
    const bonds=graph.bonds.map((e)=>({...e}));
    expect(p.setSupportNetworks([{nodes,bonds}])).toBe(true);
    nodes[0]!.rooted=false; bonds.pop();
    expect(p.setSupportNetworks([{nodes,bonds}])).toBe(false);
    expect(p.strike(hit(100,200),gate(8))).toMatchObject({hit:"piece",loose:ids[0]});
    expect(p.takeEvents().filter((e)=>e.kind==="loose")).toHaveLength(8);
  });
});
