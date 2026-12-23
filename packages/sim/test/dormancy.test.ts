// ADR-030 (P2 B5): dormancy, damage that persists without bodies. D1–D5 and the sim side of D7,
// written against the sim: whole sleeping islands give up their bodies and keep their matter;
// they wake bottom up, at their poses, with no pop.
import { describe, expect, it } from "vitest";
import type { JayMatter, PiecePhysics, PropPhysics } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { FIXED_DT, DEFAULT_DORMANCY, createPhysics, type FractureGate, type NewAtom } from "../src/index.js";
import { defaultMatterMaterial } from "../src/matter.js";
import { level } from "./support/movement.js";

const PROPS: PropPhysics = { density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 }, friction: 0.6, restitution: 0, throwSpeedMax: 1400, throwSpin: 0, staticMarginPx: 160, maxStaticBodies: 300, maxDynamicProps: 150, hitSpeedMin: 150 };
const PIECES: PiecePhysics = { maxPieces: 400, zoneHalfW: 260, zoneHalfH: 120, zoneMovePx: 80, attachSpeed: 900, cohesionSpeed: 450, minAreaPx2: 720,
  neighbourGapEm: 1, kickMass: 2, kickSpeed: 700, kickLift: 0.35, kickReachPx: 7, strikeRestitution: 0.2, strikeFriction: 0.6, hardLandingDropPx: 270, loadCapacity: 200, loadBreakSteps: 6, maxSpinRadS: 8 };
const MATTER: JayMatter = { jayMassKg: 70, pushMassKg: 32, strainFactor: 3, supportSpeed: 30, hitImpulse: 200 };
const open: FractureGate = { admissible: { has: () => true }, budget: { bodies: Infinity, atoms: Infinity } };
const G = 2400, FLOOR = 900, W = 48, H = 18;
const steps = (ms: number) => Math.ceil(ms / 1000 / FIXED_DT);

const scene = (o: { jay?: boolean } = {}) => {
  const lv = level({ width: 4000, height: 1000, platforms: [{ x0: 0, x1: 4000, y: FLOOR, blockId: 0, charStart: 0, charEnd: 4, kind: "line" }] });
  const base = { level: lv, physics: PROPS, gravityPx: G, rng: seededRng(3), pieces: PIECES };
  const p = o.jay ? createPhysics({ ...base, jay: MATTER, maxSlopeDeg: 50 }) : createPhysics(base);
  const material = defaultMatterMaterial(PROPS, PIECES);
  let n = 0;
  /** A loose word (one atom, so the blow frees it whole), put at (x, y) (centre), square. */
  const word = (x: number, y: number): number => {
    const k = n++;
    const x0 = 100 + (k % 60) * 60, y0 = 200 + Math.floor(k / 60) * 60; // made in the air, out of the way, then freed whole
    const atoms: NewAtom[] = [{ key: `w${String(k).padStart(3, "0")}`, x: x0 + W / 2, y: y0, w: W, h: H, material, group: `w${k}` }];
    const id = p.addCompound(atoms)!;
    p.strike({ from: { x: x0 + 70, y: y0 }, to: { x: x0 + 47, y: y0 }, v: { x: -700, y: 0 }, mass: 1 }, open);
    expect(p.compounds().loose, `word ${k} freed whole`).toContain(id);
    p.placeProp(id, x, y);
    return id;
  };
  const run = (k: number) => { for (let i = 0; i < k; i++) p.step(open); };
  return { p, word, run };
};
/** Compounds held dormant now, in id order. */
const dormantIds = (p: ReturnType<typeof scene>["p"]) => p.dormant().flatMap((i) => i.compounds).sort((a, b) => a - b);
/** Every atom, by key, where it is now. */
const ledger = (p: ReturnType<typeof scene>["p"]) => {
  const c = p.compounds();
  return [...c.attached, ...c.loose].flatMap((id) => p.atoms(id).map((a) => ({ body: id, ...a }))).sort((a, b) => (a.key < b.key ? -1 : 1));
};
/** A pile: `cols` words side by side, `rows` high, on the floor at x. */
const pile = (s: ReturnType<typeof scene>, x: number, cols: number, rows: number) => {
  const ids: number[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) ids.push(s.word(x + c * W + W / 2 + (r % 2) * (W / 2), FLOOR - H / 2 - r * H));
  return ids;
};

describe("ADR-030: dormancy", () => {
  it("D1: a pile of 40 words goes dormant: bodies drop to 0, the atoms are where they were, and the ledger is the same", () => {
    const s = scene();
    pile(s, 1000, 10, 4);
    s.run(steps(1500)); // settled and asleep, dormancy still off
    const before = ledger(s.p);
    expect(before).toHaveLength(40);
    expect(s.p.propCount()).toBe(40);
    s.p.setDormancy(DEFAULT_DORMANCY);
    s.run(steps(DEFAULT_DORMANCY.dormantAfterMs) + 2);
    expect(s.p.propCount(), "no bodies").toBe(0);
    expect(s.p.dormantAtoms()).toBe(40);
    const after = ledger(s.p);
    expect(after.map(({ key, body, attached }) => ({ key, body, attached }))).toEqual(before.map(({ key, body, attached }) => ({ key, body, attached })));
    for (let i = 0; i < before.length; i++) {
      expect(Math.abs(after[i]!.x - before[i]!.x)).toBeLessThan(1e-6);
      expect(Math.abs(after[i]!.y - before[i]!.y)).toBeLessThan(1e-6);
      expect(Math.abs(after[i]!.angle - before[i]!.angle)).toBeLessThan(1e-9);
    }
    expect(dormantIds(s.p)).toHaveLength(40);
    expect(s.p.matterAt("w000")?.phase).toBe("settled");
    // Still dormant, still where it was, a second later: nothing happens to it.
    s.run(60);
    expect(ledger(s.p)).toEqual(after);
  });

  it("D2: Jay walking into a dormant pile wakes it before he touches it; no body moves over 0.5 px in its first awake step", () => {
    const s = scene({ jay: true });
    const ids = pile(s, 1000, 10, 4);
    s.p.setDormancy(DEFAULT_DORMANCY);
    s.p.setJay({ x: 600, y: FLOOR - 40, w: 54, h: 80, vx: 0, vy: 0 });
    s.run(steps(1500 + DEFAULT_DORMANCY.dormantAfterMs) + 2);
    expect(s.p.propCount()).toBe(0);
    const resting = new Map(ledger(s.p).map((a) => [a.key, a]));
    let woke = -1;
    let x = 600;
    for (let i = 0; i < 120 && woke < 0; i++) {
      x += 4; // 240 px/s
      s.p.setJay({ x, y: FLOOR - 40, w: 54, h: 80, vx: 240, vy: 0 });
      s.p.step(open);
      if (s.p.propCount() > 0) woke = i;
    }
    expect(woke, "woke").toBeGreaterThanOrEqual(0);
    expect(s.p.propCount()).toBe(ids.length); // the whole island
    // Before contact: his right edge short of the pile's left edge.
    expect(x + 27).toBeLessThan(1000);
    for (const a of ledger(s.p)) {
      const r = resting.get(a.key)!;
      expect(Math.hypot(a.x - r.x, a.y - r.y), a.key).toBeLessThan(0.5);
    }
  });

  it("D3: a stack of 5 words wakes bottom up with no pop: in the first 10 steps nothing moves faster than it would fall asleep at", () => {
    const s = scene();
    const ids = [0, 1, 2, 3, 4].map((r) => s.word(2000, FLOOR - H / 2 - r * H));
    s.run(steps(1500));
    s.p.setDormancy(DEFAULT_DORMANCY);
    s.run(steps(DEFAULT_DORMANCY.dormantAfterMs) + 2);
    expect(s.p.dormant()).toHaveLength(1);
    const events = s.p.takeEvents();
    expect(events.filter((e) => e.kind === "dormant")).toHaveLength(1);
    const woken = s.p.wakeIn({ x: 1990, y: FLOOR - 100, w: 20, h: 100 });
    // Bottom up: each word after the one it rests on.
    const heightOf = (id: number) => -Math.min(...s.p.atoms(id).map((a) => a.y));
    expect(woken).toEqual([...ids].sort((a, b) => heightOf(a) - heightOf(b)));
    let fastest = 0;
    for (let i = 0; i < 10; i++) {
      s.p.step(open);
      for (const id of ids) { const q = s.p.prop(id); fastest = Math.max(fastest, Math.hypot(q.vx, q.vy)); }
    }
    // Planck's linear sleep tolerance, 0.01 m/s, in px/s.
    expect(fastest).toBeLessThan(0.01 * 32);
  });

  it("D4: an island that holds up something awake never goes dormant", () => {
    const s = scene();
    const column = [0, 1].map((r) => s.word(1000, FLOOR - H / 2 - r * H));
    const top = s.word(1000, FLOOR - H / 2 - 2 * H);
    s.p.setDormancy(DEFAULT_DORMANCY);
    for (let i = 0; i < steps(4000); i++) {
      // Resting on the column and never asleep: nudged a little each step, back and forth.
      s.p.throwProp(top, i % 2 ? 2 : -2, 0);
      s.p.step(open);
    }
    expect(s.p.supports().some(([lower, upper]) => lower === column[1] && upper === top), "it rests on the column").toBe(true);
    expect(s.p.dormant()).toEqual([]);
    expect(s.p.propCount()).toBe(3);
    // Let go of it: once it sleeps too, the whole island goes.
    s.run(steps(1500 + DEFAULT_DORMANCY.dormantAfterMs) + 2);
    expect(s.p.propCount()).toBe(0);
    expect(s.p.dormant().map((i) => i.compounds.length)).toEqual([column.length + 1]);
  });

  it("D4: an island in the live zone stays awake unless bodies are under pressure", () => {
    const s = scene();
    pile(s, 1000, 4, 2);
    s.p.setDormancy(DEFAULT_DORMANCY);
    s.p.setActiveRegion({ x: 900, y: 600, w: 600, h: 400 });
    s.run(steps(1500 + DEFAULT_DORMANCY.dormantAfterMs) + 2);
    expect(s.p.propCount()).toBe(8);
    s.p.setActiveRegion({ x: 900, y: 600, w: 600, h: 400 }, true);
    s.run(2);
    expect(s.p.propCount()).toBe(0);
  });

  it("D5: reclamation order is oldest first, then farthest from Jay; dropping a record frees its atoms", () => {
    const s = scene({ jay: true });
    s.p.setJay({ x: 3800, y: FLOOR - 40, w: 54, h: 80, vx: 0, vy: 0 });
    s.p.setDormancy(DEFAULT_DORMANCY);
    pile(s, 200, 2, 1); // island A, first
    s.run(steps(300));
    pile(s, 1200, 2, 1); // B and C together, later; C nearer him
    pile(s, 2600, 2, 1);
    s.run(steps(1500 + DEFAULT_DORMANCY.dormantAfterMs) + 2);
    const info = s.p.dormant();
    expect(info).toHaveLength(3);
    const at = (x: number) => info.find((i) => i.box.x < x + 60 && i.box.x + i.box.w > x)!.id;
    const [a, b, c] = [at(200), at(1200), at(2600)];
    expect(s.p.dormantReclaimOrder()).toEqual([a, b, c]);
    expect(s.p.dropDormant(a)).toHaveLength(2);
    expect(s.p.dormantAtoms()).toBe(4);
    expect(s.p.dormantReclaimOrder()).toEqual([b, c]);
  });

  it("D7 (sim side): a changed source region wakes the islands it meets, and only those", () => {
    const s = scene();
    pile(s, 1000, 2, 1);
    pile(s, 2000, 2, 1);
    s.p.setDormancy(DEFAULT_DORMANCY);
    s.run(steps(1500 + DEFAULT_DORMANCY.dormantAfterMs) + 2);
    expect(s.p.dormant()).toHaveLength(2);
    const woken = s.p.wakeIn({ x: 1990, y: FLOOR - 30, w: 40, h: 30 });
    expect(woken).toHaveLength(2);
    expect(s.p.dormant()).toHaveLength(1);
    expect(s.p.propCount()).toBe(2);
  });

  it("is deterministic: the same scene twice, the same islands and events", () => {
    const run = () => {
      const s = scene();
      pile(s, 1000, 5, 3);
      s.p.setDormancy(DEFAULT_DORMANCY);
      s.run(steps(1500 + DEFAULT_DORMANCY.dormantAfterMs) + 2);
      s.p.wakeIn({ x: 0, y: 0, w: 4000, h: 1000 });
      s.run(30);
      return JSON.stringify([s.p.takeEvents(), ledger(s.p)]);
    };
    expect(run()).toBe(run());
  });
});

describe("ADR-030: dormancy under seeded play (D9, the sim's side of Layer 1)", () => {
  /** One seeded run: piles, then strikes, throws, wakes and Jay passing, with dormancy on throughout. */
  const play = (seed: number) => {
    const rng = seededRng(seed);
    const s = scene({ jay: true });
    s.p.setDormancy({ ...DEFAULT_DORMANCY, dormantAfterMs: 300 });
    const piles = 1 + Math.floor(rng() * 3);
    for (let i = 0; i < piles; i++) pile(s, 400 + i * 900 + Math.floor(rng() * 200), 1 + Math.floor(rng() * 4), 1 + Math.floor(rng() * 3));
    const keys = ledger(s.p).map((a) => a.key);
    let jx = 100;
    const errors: string[] = [];
    const log: string[] = [];
    for (let t = 0; t < 900; t++) {
      const r = rng();
      const all = [...s.p.compounds().loose];
      const pick = all[Math.floor(rng() * all.length)];
      if (r < 0.01 && pick !== undefined) {
        const a = s.p.atoms(pick)[0];
        if (a) s.p.strike({ from: { x: a.x + 40, y: a.y }, to: { x: a.x + 10, y: a.y }, v: { x: -900, y: -200 }, mass: 2 }, open);
        log.push(`strike ${pick}`);
      } else if (r < 0.015 && pick !== undefined && !dormantIds(s.p).includes(pick)) {
        s.p.throwProp(pick, (rng() - 0.5) * 1400, -rng() * 900);
        log.push(`throw ${pick}`);
      } else if (r < 0.02) {
        const x = Math.floor(rng() * 3600);
        log.push(`wake ${x} ${s.p.wakeIn({ x, y: 0, w: 300, h: 1000 }).length}`);
      }
      jx += 3 + (rng() < 0.3 ? 6 : 0);
      if (jx > 3900) jx = 100;
      s.p.setJay({ x: jx, y: FLOOR - 40, w: 54, h: 80, vx: 240, vy: 0 });
      s.p.step(open);
      // No atom missing or in two places, whether its compound has a body or not.
      const now = ledger(s.p).map((a) => a.key);
      if (now.join() !== keys.join()) errors.push(`step ${t}: ledger changed`);
      // A dormant compound has no body; a loose one with a body isn't dormant.
      const c = s.p.compounds();
      const dormant = dormantIds(s.p);
      const bodies = new Set(s.p.props().map((q) => q.id));
      for (const id of dormant) if (bodies.has(id)) errors.push(`step ${t}: dormant ${id} has a body`);
      for (const id of c.loose) if (!bodies.has(id) && !dormant.includes(id)) errors.push(`step ${t}: loose ${id} has neither`);
      if (s.p.dormantAtoms() !== dormant.reduce((n, id) => n + s.p.atoms(id).length, 0)) errors.push(`step ${t}: dormant atom count`);
      if (errors.length) break;
    }
    return { errors, trace: JSON.stringify([log, s.p.takeEvents(), ledger(s.p)]) };
  };
  it("200 seeds: the ledger never changes, a dormant compound never has a body, and every run replays exactly", () => {
    let dormantSeen = 0;
    for (let seed = 1; seed <= 200; seed++) {
      const a = play(seed);
      expect(a.errors, `seed ${seed}`).toEqual([]);
      if (a.trace.includes('"dormant"')) dormantSeen++;
      if (seed % 20 === 0) expect(play(seed).trace, `seed ${seed} replays`).toBe(a.trace);
    }
    expect(dormantSeen, "dormancy happened in most runs").toBeGreaterThan(150);
  }, 120_000);
});

