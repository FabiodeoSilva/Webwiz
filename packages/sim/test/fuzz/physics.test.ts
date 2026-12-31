import { describe, it, vi } from "vitest";
import { World } from "planck";
import type { PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { buildLevel, createPhysics, defaultMatterMaterial, type MatterAssembly, type NewAtom, type MatterSourceSpan } from "../../src/index.js";
import { campaign, requireInvariant, same, STEPS, verifyReplay } from "@webwiz/test-fixtures/campaign";

const PROPS: PropPhysics = {
  density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 6,
  staticMarginPx: 160, maxStaticBodies: 24, maxDynamicProps: 8, hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05,
};
const PIECES: PiecePhysics = {
  maxPieces: 24, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450,
  minAreaPx2: 720, neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35,
  kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270,
  loadCapacity: 200, loadBreakSteps: 6,
};
const level = (dy = 0) => buildLevel({ platforms: [{ x0: 50, x1: 950, y: 650 + dy, blockId: 0, charStart: 0, charEnd: 80, kind: "line" }],
  solids: [], width: 1000, height: 1000, contentEmPx: 16 });
const kinds = ["activate", "strike", "denied", "carry", "throw", "step", "restore", "duplicate", "reflow", "dismiss", "prop"] as const;
type Action = { kind: typeof kinds[number]; slot: number; value: number };
const generate = (seed: number): Action[] => {
  const rng = seededRng(seed);
  const pick = (n: number) => Math.floor(rng() * n);
  return Array.from({ length: STEPS }, () => ({ kind: kinds[pick(kinds.length)]!, slot: pick(8), value: pick(8) }));
};
const atom = (slot: number): NewAtom => ({ key: `word:${slot}`, x: 100 + slot * 90, y: 300, w: 34, h: 18,
  sourceSpan: { block: "text", start: slot * 4, end: slot * 4 + 4 } });

export const replay = (seed: number, actions: readonly Action[]) => {
  const spy = vi.spyOn(World.prototype, "createBody");
  const p = createPhysics({ level: level(), physics: PROPS, gravityPx: 2200, rng: seededRng(seed), pieces: PIECES });
  const world = spy.mock.contexts[0] as World | undefined;
  spy.mockRestore();
  if (!world) throw new Error("Planck world not captured");
  const known = new Map<string, MatterSourceSpan>();
  const trace: unknown[] = [];
  const audit = () => {
    const byKey = [...known].sort(([a], [b]) => a.localeCompare(b)).map(([key, source]) => {
      const state = p.matterAt(key);
      requireInvariant(state !== null && same(state.sourceSpan, source), "3", `lost or changed source identity ${key}`);
      return state!;
    });
    const compounds = p.compounds();
    const props = p.props();
    const ids = [...compounds.attached, ...props.map(x => x.id)];
    requireInvariant(new Set(ids).size === ids.length, "1", "duplicate body id");
    const graphKeys = [...compounds.attached, ...compounds.loose].flatMap(id => p.atoms(id).map(x => x.key));
    requireInvariant(new Set(graphKeys).size === graphKeys.length && graphKeys.every(key => known.has(key)), "1", "compound contains duplicate or unknown atom");
    requireInvariant(byKey.every(s => ids.includes(s.body) && [s.x, s.y, s.angle].every(Number.isFinite)), "3", "missing body or invalid pose");
    requireInvariant(p.propCount() <= PROPS.maxDynamicProps && p.pieceCount().atoms <= PIECES.maxPieces && p.statics().alive <= PROPS.maxStaticBodies, "7", "resource cap exceeded");
    requireInvariant(world.getBodyCount() === 1 + p.statics().alive + ids.length && world.getJointCount() === 0, "7", "orphan/missing Planck bodies or joints");
    for (let i = 0; i < byKey.length; i++) for (let j = i + 1; j < byKey.length; j++) {
      const a = byKey[i]!.sourceSpan!, b = byKey[j]!.sourceSpan!;
      requireInvariant(a.block !== b.block || a.end <= b.start || b.end <= a.start, "1", "overlapping live matter");
    }
    return { byKey, compounds, props, statics: p.statics() };
  };
  const dismiss = () => {
    for (const id of p.compounds().attached) p.removeCompound(id);
    for (const { id } of p.props()) p.removeProp(id);
    known.clear();
    p.step();
    requireInvariant(world.getBodyCount() === 1 && world.getContactCount() === 0, "7", "dismiss retained solver resources");
  };
  for (const a of actions) {
    const n = atom(a.slot);
    const state = p.matterAt(n.key);
    if (a.kind === "activate" || a.kind === "prop") {
      const before = audit();
      const atoms = a.kind === "activate" && a.value % 2 === 0 ? [n, atom(a.slot ^ 1)] : [n];
      const id = a.kind === "activate" ? p.addCompound(atoms) : p.addProp({ kind: "word", x: n.x, y: n.y, w: n.w, h: n.h, matter: { key: n.key, sourceSpan: n.sourceSpan } });
      if (id !== null) for (const item of atoms) known.set(item.key, item.sourceSpan!);
      else requireInvariant(same(before, audit()), "4", "failed activation changed matter");
    } else if (a.kind === "duplicate" && state) {
      const before = audit();
      requireInvariant(p.addCompound([{ ...n, key: `${n.key}:duplicate`, x: n.x + 10 }]) === null, "1", "duplicate source admitted");
      requireInvariant(same(before, audit()), "4", "duplicate admission changed graph");
    } else if ((a.kind === "strike" || a.kind === "denied") && state?.phase === "attached") {
      const before = audit();
      const strike = { from: { x: state.x - 40, y: state.y }, to: { x: state.x, y: state.y }, v: { x: 1400, y: 0 }, mass: 20 };
      if (a.kind === "denied") {
        p.strike(strike, { admissible: new Set(), budget: { bodies: 0, atoms: 0, rects: 0 } });
        // The striker may contact another loose body; refusal must preserve the target's source graph.
        requireInvariant(same(before.byKey.map(s => [s.key, s.body, s.phase]), audit().byKey.map(s => [s.key, s.body, s.phase])), "4", "denied break changed graph");
      } else p.strike(strike);
    } else if (state && state.phase !== "attached" && state.phase !== "suspended" && a.kind === "carry") {
      p.carry(state.body, n.x, 150 + a.value * 20);
    } else if (state && state.phase === "carried" && a.kind === "throw") {
      p.throwProp(state.body, (a.value - 4) * 100, -150);
    } else if (a.kind === "step") {
      for (let i = 0; i <= a.value; i++) p.step();
    } else if (a.kind === "restore" && state) {
      const keys = p.compounds().attached.includes(state.body) || p.compounds().loose.includes(state.body) ? p.atoms(state.body).map(x => x.key) : [state.key];
      if (p.compounds().attached.includes(state.body)) p.removeCompound(state.body); else p.removeProp(state.body);
      for (const key of keys) known.delete(key);
    } else if (a.kind === "reflow") {
      p.setLevel(level(a.value));
      p.step();
    } else if (a.kind === "dismiss") dismiss();
    trace.push({ state: audit(), events: p.takeEvents(), hits: p.takeHits() });
  }
  dismiss();
  return trace;
};

describe("Layer 1: real physics invariant fuzzer", () => {
  it("replays bounded activation, strikes, throw, reflow and teardown", async () => campaign("physics", generate, replay), 60_000);
});

// A separate cohort campaign explicitly exercises relation-only containment
// and all-or-nothing reservation under different body/atom budgets.
type ContainAction = { bodies: number; atoms: number; missing: number };
const containGenerate = (seed: number): ContainAction[] => {
  const rng = seededRng(seed);
  return [{ bodies: 4, atoms: 6, missing: 6 }, ...Array.from({ length: 12 }, () => ({ bodies: Math.floor(rng()*5), atoms: Math.floor(rng()*8), missing: Math.floor(rng()*7) }))];
};
export const containReplay = (seed: number, actions: readonly ContainAction[]) => {
  const material = { ...defaultMatterMaterial(PROPS, PIECES), density: 1, attachmentSpeed: 100, attachmentFloorKg: .1, bondFloorKg: 100, cohesionSpeed: 1e6 };
  const a = (key: string, x: number, y: number, w: number, h: number, i: number): NewAtom => ({ key, x, y, w, h, material, sourceSpan: { block: "shell-scene", start: i, end: i+1 } });
  const walls = [a("left",154,136,8,72,0),a("right",246,136,8,72,1),a("base",200,176,100,8,2)];
  const cargo = [a("A",174,120,10,14,3),a("B",200,128,10,14,4),a("C",226,120,10,14,5)];
  const all = [...walls,...cargo];
  const policy = (n: number): MatterAssembly => ({ propKind: "word", fracture: { mode: "release", count: n, threshold: { basis: "contact-attachment" } } });
  const trace: unknown[] = [];
  for (const action of actions) {
    const p = createPhysics({ level: level(), physics: PROPS, gravityPx: 1200, rng: seededRng(seed), pieces: PIECES });
    const shell = p.addCompound(walls, undefined, { ...policy(3), geometry: "fixtures", bonds: [{ a:"left",b:"base" },{ a:"right",b:"base" }] })!;
    const contents = cargo.map(c => p.addCompound([c], undefined, policy(1))!);
    requireInvariant(shell !== null && contents.every(id => id !== null), "11", "shell or cargo admission failed");
    requireInvariant(p.setContainments([{ shell, contents, cavity: { x:158,y:100,w:84,h:72 } }]), "11", "valid containment refused");
    const allowed = action.bodies >= 4 && action.atoms >= 6 && action.missing === 6;
    p.strike({ from: { x:138,y:143 }, to: { x:155,y:143 }, v: { x:700,y:0 }, mass: 1 },
      { admissible: new Set(all.filter((_,i)=>i !== action.missing).map(x=>x.key)), budget: { bodies: action.bodies, atoms: action.atoms } });
    const { loose } = p.compounds();
    requireInvariant(loose.length === (allowed ? 4 : 0), "4", "containment release was not an atomic cohort");
    const keys = all.map(x => {
      const state = p.matterAt(x.key);
      requireInvariant(state !== null && same(state.sourceSpan, x.sourceSpan), "3", "containment lost source identity");
      return state!;
    });
    requireInvariant(new Set(keys.slice(3).map(x=>x.body)).size === 3 && keys.slice(3).every(x=>x.body !== shell), "11", "shell absorbed cargo identity");
    const events = p.takeEvents();
    requireInvariant(allowed ? same(events.filter(e=>e.kind==="loose").flatMap(e=>e.atoms).sort(), all.map(x=>x.key).sort()) : events.length === 0, "4", "containment event batch differs from committed state");
    trace.push({ keys, loose, events });
  }
  return trace;
};
describe("Layer 1: containment cohort fuzzer", () => {
  it("regression containment invariant 11 seed 2654435769", async () => {
    await verifyReplay(containReplay, 2654435769, [{ bodies: 0, atoms: 5, missing: 0 }]);
  });
  it("checks randomized atomic shell and cargo admission against independent budgets", async () => campaign("containment", containGenerate, containReplay, "containReplay"), 60_000);
});
