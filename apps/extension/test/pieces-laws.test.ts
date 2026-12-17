// Physics P1's laws on the extension's side (docs/plans/physics.md): L1, the source
// ledger (one owner per piece of the page, claimed in the same step); L7, what a new
// layout epoch heals; L8, a piece in use is never taken away. Run against the real
// physics and controller, with the game's own default tuning.
import { describe, expect, it } from "vitest";
import { DEFAULT_PIECE_PHYSICS, DEFAULT_PROP_PHYSICS, DEFAULT_TUNING } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { FIXED_DT, buildLevel, createPhysics, createWorld, groundOf, step, type PlatformInput, type StrikeRecord } from "@webwiz/sim";
import { claimGrab, claimLoose, createLedger, type LiveAtom } from "../lib/ledger";
import { healOnEpoch, healsNow, idleAfter, useOf, type Box } from "../lib/piece-heal";

const levelOf = (platforms: PlatformInput[]) => buildLevel({ platforms, solids: [], width: 1200, height: 1000, contentEmPx: 16 });

/** Three words on a line, attached as one compound, and the ledger's view of them. */
const line = () => {
  const lv = levelOf([{ x0: 0, x1: 1200, y: 300, blockId: 0, charStart: 0, charEnd: 20, kind: "line" }]);
  const physics = createPhysics({ level: lv, physics: DEFAULT_PROP_PHYSICS, gravityPx: DEFAULT_TUNING.gravity, rng: seededRng(1), pieces: DEFAULT_PIECE_PHYSICS });
  const words = [
    { key: "a", x: 420, w: 36, start: 0, end: 4 },
    { key: "b", x: 466, w: 44, start: 5, end: 10 },
    { key: "c", x: 518, w: 48, start: 11, end: 17 },
  ];
  physics.addCompound(words.map((w) => ({ key: w.key, x: w.x, y: 311, w: w.w, h: 18 })));
  const live = new Map<string, LiveAtom>(words.map((w) => [w.key, { key: w.key, interval: { block: "f:0", start: w.start, end: w.end } }]));
  return { physics, live, ledger: createLedger(), words };
};
/** A kick into word b's left side, hard. */
const kickB: StrikeRecord = { from: { x: 441, y: 311 }, to: { x: 470, y: 311 }, v: { x: 1400, y: -300 }, mass: 6 };

/** The game's handling of a step's events: words that came off are claimed for their body. */
const absorb = (s: ReturnType<typeof line>) => {
  for (const e of s.physics.takeEvents()) if (e.kind === "loose") claimLoose(s.ledger, s.live, `piece:${e.id}`, e.atoms);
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
    expect(broke.owner).toBe(`piece:${broke.holding[0]}`);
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
    expect(claimLoose(ledger, live, "piece:1", ["a"])).toBeNull();
    expect(ledger.ownerOf(atom.interval)).toBeNull();
    expect(live.has("a")).toBe(true);
    text = "word";
    expect(claimLoose(ledger, live, "piece:1", ["a"])).toEqual([atom]);
    expect(ledger.ownerOf(atom.interval)).toBe("piece:1");
  });
});

describe("L7: a new layout epoch", () => {
  it("law test 7: a resize heals far, unheld loose pieces and keeps held ones and those in the zone", () => {
    const zone: Box = { x: 0, y: 0, w: 520, h: 240 };
    const far: Box = { x: 900, y: 600, w: 40, h: 18 };
    const near: Box = { x: 200, y: 100, w: 40, h: 18 };
    const heal = healOnEpoch(
      [
        { key: "far", held: false, box: far },
        { key: "held far", held: true, box: far },
        { key: "near", held: false, box: near },
      ],
      zone,
    );
    expect(heal).toEqual(["far"]);
  });
});

describe("L8: useful pieces aren't taken away", () => {
  it("law test 8: a piece used as a bridge never heals while stood on; left alone out of view, it heals after healAfter", () => {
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
    const healAfter = 25;
    const zone: Box = { x: 5000, y: 5000, w: 10, h: 10 }; // the zone elsewhere: only standing on it keeps it
    let idle = 0;
    let stoodSteps = 0;
    const tick = () => {
      physics.step();
      world.surfaces = physics.surfaces();
      step(world, [], FIXED_DT);
      const s = physics.prop(id);
      const box = { x: s.x - s.w / 2, y: s.y - s.h / 2, w: s.w, h: s.h };
      const ground = groundOf(world.wizard);
      const use = useOf({ box, held: false, stoodOn: ground?.kind === "prop" && ground.id === id, wizard: { x: world.wizard.x, y: world.wizard.y, w: world.wizard.w, h: world.wizard.h }, others: [], zone });
      if (use.stoodOn) stoodSteps++;
      idle = idleAfter(idle, use, FIXED_DT);
      return { use, heals: healsNow(idle, healAfter, false) };
    };
    // He stands on it for twice healAfter: it never heals.
    for (let i = 0; i < Math.ceil((2 * healAfter) / FIXED_DT); i++) expect(tick().heals).toBe(false);
    expect(stoodSteps).toBeGreaterThan(Math.ceil((1.9 * healAfter) / FIXED_DT));
    // He leaves: healAfter later, out of view, it heals, and not a step before.
    Object.assign(world.wizard, { x: 700, y: 500 - world.wizard.h, vx: 0, vy: 0 });
    let healedAt = -1;
    for (let i = 0; i < Math.ceil((healAfter + 2) / FIXED_DT) && healedAt < 0; i++) if (tick().heals) healedAt = (i + 1) * FIXED_DT;
    expect(healedAt).toBeGreaterThanOrEqual(healAfter - 0.1);
    expect(healedAt).toBeLessThan(healAfter + 1);
  });

  it("held, touching the wizard or a prop, holding another piece up, or in the zone: in use", () => {
    const box: Box = { x: 100, y: 100, w: 40, h: 18 };
    const away: Box = { x: 900, y: 900, w: 10, h: 10 };
    const base = { box, held: false, stoodOn: false, wizard: away, others: [] as Box[], zone: away };
    expect(Object.values(useOf(base)).some(Boolean)).toBe(false);
    expect(useOf({ ...base, held: true }).held).toBe(true);
    expect(useOf({ ...base, wizard: { x: 140, y: 90, w: 20, h: 40 } }).touchingWizard).toBe(true);
    expect(useOf({ ...base, others: [{ x: 110, y: 80, w: 20, h: 20 }] }).supporting).toBe(true);
    expect(useOf({ ...base, zone: { x: 0, y: 0, w: 200, h: 200 } }).inZone).toBe(true);
  });
});
