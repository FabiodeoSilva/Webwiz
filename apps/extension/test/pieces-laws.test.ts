// Physics P1's laws on the extension's side (docs/plans/physics.md): L1, the source
// ledger (one owner per piece of the page, claimed in the same step); L7, what a new
// layout epoch heals; L8, a piece in use is never taken away. Run against the real
// physics and controller, with the game's own default tuning.
import { describe, expect, it } from "vitest";
import { DEFAULT_PIECE_PHYSICS, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { FIXED_DT, buildLevel, createPhysics, createWorld, groundOf, step, type PlatformInput, type StrikeRecord } from "@webwiz/sim";
import { claimGrab, claimLoose, createLedger, pieceObj, type LiveAtom } from "../lib/ledger";
import { publishBody, publishCohorts } from "../lib/fracture";
import { healAtCap, healOnEpoch, useOf, type Box } from "../lib/piece-heal";
import { createPieces } from "../lib/pieces";
import { sameLayout } from "../lib/same-layout";
import { fitsFrameRelease } from "../lib/frame-containment";

it("admits only cargo that can release together with the whole frame", () => {
  expect(fitsFrameRelease(12, 18, 30)).toBe(true);
  expect(fitsFrameRelease(12, 19, 30)).toBe(false);
  expect(fitsFrameRelease(12, 20, 30)).toBe(false);
  expect(fitsFrameRelease(9, 21, 30)).toBe(true);
});

const levelOf = (platforms: PlatformInput[]) => buildLevel({ platforms, solids: [], width: 1200, height: 1000, contentEmPx: 16 });

it("reuses a measured layout only with matching support, source and offsets", () => {
  const p: PlatformInput = { x0: 10, x1: 100, y: 50, blockId: 2, source: 9, charStart: 0, charEnd: 7, kind: "line" };
  const level = levelOf([p]);
  expect(sameLayout(level, levelOf([{ ...p }]))).toBe(true);
  for (const change of [{ y: 51 }, { source: 10 }, { charStart: 1 }, { blockId: 3 }]) {
    expect(sameLayout(level, levelOf([{ ...p, ...change }]))).toBe(false);
  }
});

/** Three words on a line, attached as one compound, and the ledger's view of them. */
const line = () => {
  const lv = levelOf([{ x0: 0, x1: 1200, y: 300, blockId: 0, charStart: 0, charEnd: 20, kind: "line" }]);
  const physics = createPhysics({ level: lv, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity, rng: seededRng(1), pieces: DEFAULT_PIECE_PHYSICS });
  const words = [
    { key: "a", x: 420, w: 36, start: 0, end: 4 },
    { key: "b", x: 466, w: 44, start: 5, end: 10 },
    { key: "c", x: 518, w: 48, start: 11, end: 17 },
  ];
  physics.addCompound(words.map((w) => ({ key: w.key, x: w.x, y: 311, w: w.w, h: 18, sourceSpan: { block: "f:0", start: w.start, end: w.end } })));
  const live = new Map<string, LiveAtom>(words.map((w) => [w.key, { key: w.key, interval: { block: "f:0", start: w.start, end: w.end } }]));
  return { physics, live, ledger: createLedger(), words };
};
/** A kick into word b's left side, hard. */
const kickB: StrikeRecord = { from: { x: 441, y: 311 }, to: { x: 470, y: 311 }, v: { x: 1400, y: -300 }, mass: 6 };

/** The game's handling of a step's events: words that came off are claimed for their body. */
const absorb = (s: ReturnType<typeof line>) => {
  for (const e of s.physics.takeEvents()) if (e.kind === "loose") claimLoose(s.ledger, s.live, pieceObj(e.id), e.atoms);
};
/** Where word b is: the compounds holding it (attached or loose), and who owns its source. */
const whereIsB = (s: ReturnType<typeof line>) => {
  const { attached, loose } = s.physics.compounds();
  const holding = [...attached, ...loose].filter((id) => s.physics.atoms(id).some((a) => a.key === "b"));
  return { holding, owner: s.ledger.ownerOf({ block: "f:0", start: 5, end: 10 }) };
};

describe("L1: one owner per piece of the page", () => {
  it("law test 1: an E-grab and a kick on the same word in the same step leave one owner and no copy, whichever comes first", () => {
    // The grab first: claimed, and out of its compound at once; the kick then can't take it.
    const g = line();
    expect(claimGrab(g.ledger, g.live, g.physics, "l:p1", { block: "f:0", start: 5, end: 10 })).toBe(true);
    g.physics.strike(kickB);
    absorb(g);
    expect(whereIsB(g)).toEqual({ holding: [], owner: "l:p1" });
    // The kick first: it comes off on its body, claimed for it; the grab is refused.
    const k = line();
    k.physics.strike(kickB);
    absorb(k);
    const broke = whereIsB(k);
    expect(broke.holding).toHaveLength(1);
    expect(broke.owner).toBe(pieceObj(broke.holding[0]!));
    expect(claimGrab(k.ledger, k.live, k.physics, "l:p1", { block: "f:0", start: 5, end: 10 })).toBe(false);
    expect(whereIsB(k)).toEqual(broke);
  });

  it("a claim overlapping another owner's is refused, part of a word too; released, it can be claimed again", () => {
    const ledger = createLedger();
    expect(ledger.claim("x", [{ block: "f:0", start: 5, end: 10 }])).toBe(true);
    expect(ledger.claim("y", [{ block: "f:0", start: 9, end: 11 }])).toBe(false);
    expect(ledger.claim("y", [{ block: "f:1", start: 5, end: 10 }])).toBe(true); // another block
    ledger.release("x");
    expect(ledger.claim("y", [{ block: "f:0", start: 9, end: 11 }])).toBe(true);
  });
});

describe("a break commits only over the text it was read with", () => {
  it("a loose word whose text changed on the page since its read is refused: no claim, still live for the next read", () => {
    let text = "word";
    const atom = { key: "a", interval: { block: "f:0", start: 0, end: 4 }, unchanged: () => text === "word" };
    const ledger = createLedger();
    const live = new Map([["a", atom]]);
    text = "WORD"; // a script rewrote it
    expect(claimLoose(ledger, live, pieceObj(1), ["a"])).toBeNull();
    expect(ledger.ownerOf(atom.interval)).toBeNull();
    expect(live.has("a")).toBe(true);
    text = "word";
    expect(claimLoose(ledger, live, pieceObj(1), ["a"])).toEqual([atom]);
    expect(ledger.ownerOf(atom.interval)).toBe(pieceObj(1));
  });
});

describe("L7: a real layout change", () => {
  it("law test 7: a resize heals every loose piece nobody holds, near him or far, and keeps held ones", () => {
    const heal = healOnEpoch([
      { key: "far", held: false },
      { key: "held", held: true },
      { key: "near", held: false },
    ]);
    expect(heal).toEqual(["far", "near"]);
  });
});

describe("L8: pieces never heal while the player is here, except at the body cap", () => {
  it("law test 8: a bridge never heals, stood on or left alone; at the cap it heals only once he's off it", () => {
    // Two ledges with a gap between them, and a loose word lying across it.
    const lv = levelOf([
      { x0: 100, x1: 400, y: 500, blockId: 0, charStart: 0, charEnd: 10, kind: "line" },
      { x0: 460, x1: 800, y: 500, blockId: 1, charStart: 0, charEnd: 10, kind: "line" },
    ]);
    const physics = createPhysics({ level: lv, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity, rng: seededRng(1), pieces: DEFAULT_PIECE_PHYSICS });
    const id = physics.addCompound([{ key: "bridge", x: 430, y: 489, w: 120, h: 18 }])!;
    physics.strike({ from: { x: 430, y: 470 }, to: { x: 430, y: 489 }, v: { x: 0, y: 900 }, mass: 20 }); // off the page
    expect(physics.compounds().loose).toEqual([id]);
    const tuning = { ...DEFAULT_TUNING, wizardWidth: 30, airJumps: 0 };
    const world = createWorld(lv, tuning, { x: 415, y: 300 });
    let stoodSteps = 0;
    const tick = (atCap: boolean) => {
      physics.step();
      world.surfaces = physics.surfaces();
      step(world, [], FIXED_DT);
      const s = physics.prop(id);
      const box = { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
      const ground = groundOf(world.wizard);
      const him = { x: world.wizard.x, y: world.wizard.y, w: world.wizard.w, h: world.wizard.h };
      const use = useOf({ box, held: false, stoodOn: ground?.kind === "prop" && ground.id === id, wizard: him, others: [] });
      if (use.stoodOn) stoodSteps++;
      return healAtCap({ atCap, wizard: him, pieces: [{ key: id, use, looseSince: 0, box }] });
    };
    // Under the cap: a minute stood on, then a minute alone, and it never heals.
    for (let i = 0; i < Math.ceil(60 / FIXED_DT); i++) expect(tick(false)).toBeNull();
    expect(stoodSteps).toBeGreaterThan(Math.ceil(59 / FIXED_DT));
    // At the cap while he stands on it: still never.
    for (let i = 0; i < 60; i++) expect(tick(true)).toBeNull();
    Object.assign(world.wizard, { x: 700, y: 500 - world.wizard.h, vx: 0, vy: 0 });
    for (let i = 0; i < Math.ceil(60 / FIXED_DT); i++) expect(tick(false)).toBeNull();
    // At the cap, with him gone: it's the one that heals.
    expect(tick(true)).toBe(id);
  });

  it("at the cap the oldest piece not in use heals, the farthest from him among equals; none when all are in use", () => {
    const him: Box = { x: 0, y: 0, w: 20, h: 40 };
    const idle = { held: false, stoodOn: false, touchingWizard: false, touchingProp: false, supporting: false };
    const at = (x: number): Box => ({ x, y: 500, w: 40, h: 18 });
    const pieces = [
      { key: "new far", use: idle, looseSince: 50, box: at(3000) },
      { key: "old near", use: idle, looseSince: 10, box: at(100) },
      { key: "old far", use: idle, looseSince: 10, box: at(900) },
      { key: "oldest, held", use: { ...idle, held: true }, looseSince: 1, box: at(2000) },
    ];
    expect(healAtCap({ atCap: false, wizard: him, pieces })).toBeNull();
    expect(healAtCap({ atCap: true, wizard: him, pieces })).toBe("old far");
    for (const use of ["held", "stoodOn", "touchingWizard", "touchingProp", "supporting"] as const) {
      expect(healAtCap({ atCap: true, wizard: him, pieces: pieces.map((p) => ({ ...p, use: { ...idle, [use]: true } })) }), use).toBeNull();
    }
  });

  it("held, stood on, touching the wizard or a prop, or holding another piece up: in use", () => {
    const box: Box = { x: 100, y: 100, w: 40, h: 18 };
    const away: Box = { x: 900, y: 900, w: 10, h: 10 };
    const base = { box, held: false, stoodOn: false, wizard: away, others: [] as Box[] };
    expect(Object.values(useOf(base)).some(Boolean)).toBe(false);
    expect(useOf({ ...base, held: true }).held).toBe(true);
    expect(useOf({ ...base, stoodOn: true }).stoodOn).toBe(true);
    expect(useOf({ ...base, wizard: { x: 140, y: 90, w: 20, h: 40 } }).touchingWizard).toBe(true);
    expect(useOf({ ...base, others: [{ x: 110, y: 80, w: 20, h: 20 }] }).supporting).toBe(true);
    expect(useOf({ ...base, others: [{ x: 140.5, y: 100, w: 20, h: 18 }] }).touchingProp).toBe(true);
  });
});

describe("A1: atomic fracture on the host's side (decision record after #161, finding 1)", () => {
  const stubPieces = () =>
    createPieces({
      tuning: DEFAULT_PIECE_PHYSICS,
      read: () => {
        throw new Error("no reading in this test");
      },
      blockRefOf: () => null,
      taken: () => false,
      ledger: createLedger(),
      snapshot: () => null,
    });

  it("a loose event and a split in the same step, the parent refused: the child is refused too, never an orphan", () => {
    const pieces = stubPieces();
    // Word "x" isn't live (the page changed since the read): its body is refused, and so is the part that split off it.
    const { loosened, splits, refused } = pieces.take([
      { kind: "loose", id: 7, atoms: ["x", "y"] },
      { kind: "split", from: 7, id: 8, atoms: ["y"] },
    ]);
    expect(loosened).toEqual([]);
    expect(splits).toEqual([]);
    expect(refused).toEqual([7, 8]);
  });

  it("the refused parent and child both welded back: no body left in the engine, the same count of attached atoms", () => {
    const lv = levelOf([{ x0: 0, x1: 1200, y: 600, blockId: 0, charStart: 0, charEnd: 20, kind: "line" }]);
    const physics = createPhysics({ level: lv, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity, rng: seededRng(1), pieces: DEFAULT_PIECE_PHYSICS });
    const id = physics.addCompound([
      { key: "a", x: 330, y: 300, w: 40, h: 18 },
      { key: "b", x: 370, y: 300, w: 40, h: 18 },
    ])!;
    const atoms = physics.pieceCount().atoms;
    physics.strike({ from: { x: 314, y: 280 }, to: { x: 314, y: 300 }, v: { x: 0, y: 500 }, mass: 1 });
    physics.strike({ from: { x: 352, y: 280 }, to: { x: 352, y: 300 }, v: { x: 0, y: 500 }, mass: 1 });
    expect(physics.compounds().loose).toEqual([id]);
    physics.throwProp(id, 0, 1400);
    let child: number | null = null;
    for (let i = 0; i < 120 && child === null; i++) {
      physics.step();
      for (const e of physics.takeEvents()) if (e.kind === "split") child = e.id;
    }
    expect(child).not.toBeNull();
    expect(physics.props()).toHaveLength(2);
    for (const body of [id, child!]) expect(physics.reattach(body)).toBe(true);
    expect(physics.props()).toEqual([]);
    expect(physics.pieceCount().atoms).toBe(atoms);
  });

  it("a mask refused on the first atom: no mask left open and no view made", () => {
    const opened: number[] = [];
    const closed: number[] = [];
    const views: string[] = [];
    const out = publishBody(["a", "b", "c"], {
      open: () => null,
      close: (h) => closed.push(h),
      view: (w) => (views.push(w), w),
    });
    expect(out).toBeNull();
    expect({ opened, closed, views }).toEqual({ opened: [], closed: [], views: [] });
  });

  it("a mask refused on the last atom: every mask opened for the body closed again, no view made", () => {
    let next = 1;
    const open = new Set<number>();
    const views: string[] = [];
    const out = publishBody(["a", "b", "c"], {
      open: (w) => (w === "c" ? null : (open.add(next), next++)),
      close: (h) => open.delete(h),
      view: (w) => (views.push(w), w),
    });
    expect(out).toBeNull();
    expect(open.size).toBe(0);
    expect(views).toEqual([]);
    // With every mask granted: one hole and one view per word, in order.
    const all = publishBody(["a", "b"], { open: () => next++, close: () => {}, view: (w) => `view ${w}` });
    expect(all?.map((x) => [x.word, x.view])).toEqual([
      ["a", "view a"],
      ["b", "view b"],
    ]);
  });
});

it("rolls back every opened cohort when a late structural mask fails",()=>{
  const words=["a:0","b:0","a:1","b:1"];
  const key=(w:string)=>w.split(":")[0]!;
  const opened=new Set<number>(); const views:string[]=[];
  let next=1;
  const out=publishCohorts(words,{key,valid:(g)=>g.length===2,
    open:(g)=>key(g[0]!)==="b"?null:(opened.add(next),next++),
    close:(h)=>opened.delete(h),view:(w)=>(views.push(w),w)});
  expect(out).toBeNull();expect(opened.size).toBe(0);expect(views).toEqual([]);
  const success=publishCohorts(words,{key,valid:(g)=>g.length===2,open:()=>next++,close:()=>{},view:(w)=>w});
  expect(success?.map((a)=>a.word)).toEqual(words);
  expect(success?.map((a)=>a.hole)).toEqual([2,3,2,3]);
});

it("refuses an ordinary grab over protected containment cargo before claiming or removing any overlapping atom", () => {
  const ledger = createLedger();
  const live = new Map<string, LiveAtom>([
    ["a", { key: "a", interval: { block: "f:0", start: 0, end: 1 } }],
    ["b", { key: "b", interval: { block: "f:0", start: 1, end: 2 }, grabProtected: true }],
  ]);
  const removed: string[] = [];
  expect(claimGrab(ledger, live, { takeAtoms: (keys) => (removed.push(...keys), true) }, "grab", { block: "f:0", start: 0, end: 2 })).toBe(false);
  expect(ledger.size()).toBe(0);
  expect(live.size).toBe(2);
  expect(removed).toEqual([]);
});

it("rolls back a refused multi-atom extraction without losing an earlier owner claim or any live atom", () => {
  const { ledger, live, physics } = line();
  const old = { block: "other", start: 0, end: 3 };
  ledger.claim("grab", [old]);
  const affected = { block: "f:0", start: 0, end: 10 };
  expect(claimGrab(ledger, live, { takeAtoms: (keys) => {
    expect(keys).toEqual(["a", "b"]);
    expect(ledger.ownerOf(affected)).toBe("grab");
    return false;
  } }, "grab", affected)).toBe(false);
  expect(ledger.ownerOf(affected)).toBeNull();
  expect(ledger.ownerOf(old)).toBe("grab");
  expect([...live.keys()]).toEqual(["a", "b", "c"]);
  expect(claimGrab(ledger, live, physics, "grab", affected)).toBe(true);
  expect([...live.keys()]).toEqual(["c"]);
});

it("S2b whole-image extraction and tiled fracture share one source claim",()=>{
  const {physics,ledger}=line();
  const atoms=Array.from({length:4},(_,i)=>({key:`image:${i}`,x:100+20*(i%2),y:100+20*Math.floor(i/2),w:20,h:20,
    sourceSpan:{block:"image:1",start:i,end:i+1}}));
  const id=physics.addCompound(atoms,undefined,{propKind:"image",fracture:{mode:"shatter",count:4,threshold:{basis:"contact-attachment"}}})!;
  const live=new Map<string,LiveAtom>(atoms.map(a=>[a.key,{key:a.key,interval:a.sourceSpan}]));
  expect(physics.takeAtoms([atoms[0]!.key])).toBe(false);
  expect(physics.atoms(id)).toHaveLength(4);
  const span={block:"image:1",start:0,end:16};
  expect(claimGrab(ledger,live,physics,"whole",span)).toBe(true);
  expect(live.size).toBe(0);
  expect(physics.compounds().attached).not.toContain(id);
  const body=physics.addProp({kind:"image",x:110,y:110,w:40,h:40,matter:{key:"whole",sourceSpan:span}})!;
  expect(body).not.toBeNull();
  expect(physics.addCompound(atoms)).toBeNull();
  expect(ledger.ownerOf(atoms[3]!.sourceSpan)).toBe("whole");
  physics.removeProp(body);
  ledger.release("whole");
  expect(physics.addCompound(atoms)).not.toBeNull();
  expect(ledger.ownerOf(span)).toBeNull();
});
