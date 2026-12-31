// Props are tangible (ADR-023, decision 3): resting and flying props are one-way,
// moving surfaces for the wizard. He lands on one from above, stands on it while it
// moves (carried along), jumps off it with its velocity added, and drops through it
// with down. Rising into one from below or walking into its side passes through.
// A carried prop isn't a surface. Thin rules are one-way platforms (decision 4).
import type { PiecePhysics, PropPhysics, Tuning } from "@webwiz/content";
import { seededRng } from "@webwiz/protocol";
import { describe, expect, it } from "vitest";
import { GROUND_KICK, kickRecord, groundOf, onGround, FIXED_DT, buildLevel, createPhysics, createWorld, step, type Command, type LevelInput, type PropSurface, type StepEvent, type World } from "../src/index.js";

// The tests' own numbers (sim imports content for types only).
const TUNING: Tuning = {
  maxSlopeDeg: 50,
  density: "A",
  wizardWidth: 18,
  wizardHeight: 44,
  walkSpeed: 220,
  runSpeed: 220,
  runRampTime: 0.4,
  groundAccel: 2400,
  airAccel: 1400,
  groundFriction: 2600,
  gravity: 2200,
  fallGravityMultiplier: 1,
  jumpSpeed: 720,
  jumpCut: 0.45,
  maxFallSpeed: 1100,
  coyoteTime: 0.1,
  jumpBuffer: 0.12,
  fallThroughSpeed: 650,
  airJumps: 0,
  holeFeetFraction: 0.6,
  healAfter: 15,
  wallSlideSpeed: 160,
  wallJumpSpeed: 760,
  wallJumpAngle: 60,
  wallJumpLock: 0.12,
  ledgeReach: 10,
  ledgeLetGoLock: 0.25,
  sprintSpeed: 420,
  crouchSpeed: 110,
  crouchHeight: 26,
  slideFriction: 500,
  bugMax: 5,
  bugSpawnEvery: 2,
  bugSpawnRange: 500,
  bugSpeed: 45,
  bugChaseSpeed: 90,
  hearts: 3,
  hurtInvulnerable: 1.2,
  knockbackSpeed: 380,
  squashSpeed: 250,
  spiderMax: 2,
  spiderSpawnEvery: 6,
  spiderSpeed: 40,
  spiderDropSpeed: 160,
  spiderClimbSpeed: 70,
  spiderChaseLines: 2,
  silkCutSpeed: 120,
};
const PHYS: PropPhysics = {
  density: { heading: 1.2, image: 2, link: 0.8, word: 0.8, crate: 1.5 },
  friction: 0.6,
  restitution: 0,
  throwSpeedMax: 1400,
  throwSpin: 6,
  staticMarginPx: 160,
  maxStaticBodies: 300,
  maxDynamicProps: 30,
  hitSpeedMin: 150, jayRestSpeedPx: 1, jaySamePlacePx: 0.05,
};
const level = (input: Partial<LevelInput> = {}) => buildLevel({ platforms: [], solids: [], width: 2000, height: 3000, contentEmPx: 14, ...input });
const feet = (w: World) => w.wizard.y + w.wizard.h;
/** A flat prop's top edge: x0..x1 at y, moved by (dx, dy) this step. */
const surface = (id: number, x0: number, x1: number, y: number, dx = 0, dy = 0, vx = dx / FIXED_DT, vy = dy / FIXED_DT): PropSurface => ({
  id,
  edge: [
    [x0, y],
    [x1, y],
  ],
  dx,
  dy,
  vx,
  vy,
});
/** A still prop's upper edge through these points, left to right (a tilted prop: one or two segments). */
const edge = (id: number, ...points: [number, number][]): PropSurface => ({ id, edge: points, dx: 0, dy: 0, vx: 0, vy: 0 });
/** The edge's height under x (between its points), as the controller should read it. */
const heightAt = (q: PropSurface, x: number): number => {
  for (let i = 1; i < q.edge.length; i++) {
    const [ax, ay] = q.edge[i - 1]!;
    const [bx, by] = q.edge[i]!;
    if (x >= ax && x <= bx) return ay + ((by - ay) * (x - ax)) / (bx - ax);
  }
  return NaN;
};
const top = (q: PropSurface) => Math.min(...q.edge.map(([, y]) => y));
/** Steps with a surface that moves by (dx, dy) each step from where it starts. */
const ride = (world: World, steps: number, start: PropSurface, commands: (i: number) => Command[] = () => []) => {
  const events: StepEvent[] = [];
  let s = start;
  for (let i = 0; i < steps; i++) {
    world.surfaces = [s];
    events.push(...step(world, commands(i), FIXED_DT));
    s = { ...s, edge: s.edge.map(([x, y]) => [x + s.dx, y + s.dy] as const) };
  }
  return { events, last: s };
};

const KICK_PIECES: PiecePhysics = {
  maxPieces:60, zoneHalfW:260, zoneHalfH:120, zoneMovePx:80,
  attachSpeed:900, cohesionSpeed:450, minAreaPx2:720, neighbourGapEm:1,
  kickMass:2, kickSpeed:700, kickLift:0.35, kickReachPx:7,
  strikeRestitution:0.2, strikeFriction:0.6, hardLandingDropPx:270, loadCapacity:200, loadBreakSteps:6,
};

const kickOnRule = (pieces: PiecePhysics = KICK_PIECES) => {
  const lv=level();
  const p=createPhysics({level:lv,physics:PHYS,gravityPx:0,rng:seededRng(1),pieces});
  const rule=p.addProp({kind:"crate",x:200,y:402,w:240,h:4})!;
  p.placeProp(rule,200,402);
  const world=createWorld(lv,TUNING,{x:100,y:356});
  p.step();
  world.surfaces=p.surfaces();
  step(world,[],FIXED_DT);
  expect(groundOf(world.wizard)).toEqual({kind:"prop",id:rule});
  return {p,world,rule};
};

describe("forward kicks on loose supports",()=>{
  for(const kickLift of [KICK_PIECES.kickLift,0]) it(`walking and repeatedly kicking along a long thin rule does not propel Jay or the rule (lift ${kickLift})`,()=>{
    const run=(kicking:boolean)=>{
      const {p,world,rule}=kickOnRule({...KICK_PIECES,kickLift});
      for(let i=0;i<30;i++){
        p.step();
        world.surfaces=p.surfaces();
        step(world,i===0?[{t:"move",x:1}]:[],FIXED_DT);
        if(kicking && i%15===3){
          const record=kickRecord(world.wizard,{active:{tick:GROUND_KICK.startupTicks,facing:1,struck:false},buffered:0},KICK_PIECES)!;
          expect(p.strike(record)).toEqual({hit:"none"});
        }
        // The boot's body for the kick's active steps (ADR-031, ruling 3): it never shoves the rule he stands on.
        const into=i%15-3;
        p.setKick(world.wizard,{active:kicking&&into>=0&&into<GROUND_KICK.activeTicks?{tick:GROUND_KICK.startupTicks+into,facing:1,struck:false}:null,buffered:0});
      }
      expect(groundOf(world.wizard)).toEqual({kind:"prop",id:rule});
      return {x:world.wizard.x,y:world.wizard.y,rule:p.prop(rule)};
    };
    // Where he and the rule are and how they move, not whether the rule sleeps: the boot's body
    // near it keeps it awake for a moment after a kick (ADR-031, ruling 3).
    const still=(r:ReturnType<typeof run>)=>({x:r.x,y:r.y,rule:{x:r.rule.x,y:r.rule.y,angle:r.rule.angle,vx:r.rule.vx,vy:r.rule.vy}});
    expect(still(run(true))).toEqual(still(run(false)));
  });

  for(const facing of [-1,1] as const) it(`still kicks a separate object ahead (facing ${facing})`,()=>{
    const {p,world,rule}=kickOnRule();
    const x=facing===1?132:88;
    const target=p.addProp({kind:"word",x,y:390,w:10,h:12})!;
    p.placeProp(target,x,390);
    // The boot's body meets it through the solver (ADR-031, ruling 3); the sweep passes it.
    const record=kickRecord(world.wizard,{active:{tick:GROUND_KICK.startupTicks,facing,struck:false},buffered:0},KICK_PIECES)!;
    expect(p.strike(record)).toEqual({hit:"none"});
    for(let t=0;t<GROUND_KICK.activeTicks;t++){
      p.setKick(world.wizard,{active:{tick:GROUND_KICK.startupTicks+t,facing,struck:false},buffered:0});
      p.step();
    }
    p.setKick(world.wizard,{active:null,buffered:0});
    expect(p.prop(target).vx*facing).toBeGreaterThan(0);
    expect(p.prop(rule).vx).toBe(0);
  });

  it("does not shield the rule from an external strike",()=>{
    const {p,rule}=kickOnRule();
    expect(p.strike({from:{x:60,y:402},to:{x:90,y:402},v:{x:700,y:0},mass:2})).toMatchObject({hit:"prop",id:rule});
    expect(p.prop(rule).vx).toBeGreaterThan(0);
  });
});

describe("props as surfaces", () => {
  it("lands on a resting prop from above", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 300 });
    const { events } = ride(world, 60, surface(7, 80, 160, 400));
    expect(onGround(world.wizard)).toBe(true);
    expect(groundOf(world.wizard)).toEqual({ kind: "prop", id: 7 });
    expect(feet(world)).toBeCloseTo(400, 6);
    expect(world.wizard.anchor).toBeNull();
    expect(events.filter((e) => e.t === "landed")).toHaveLength(1); // no impulse: his weight presses it (ADR-029)
  });

  it("stands on a falling prop: carried down and along with it", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 356 });
    ride(world, 5, surface(3, 80, 160, 400)); // land first
    expect(groundOf(world.wizard)).toEqual({ kind: "prop", id: 3 });
    const x = world.wizard.x;
    const { last } = ride(world, 30, surface(3, 80, 160, 400, 2, 6)); // 120 px/s sideways, 360 px/s down
    expect(onGround(world.wizard)).toBe(true);
    expect(feet(world)).toBeCloseTo(top(last) - last.dy, 6); // where the edge was at the last step's start, moved since
    expect(world.wizard.x).toBeCloseTo(x + 60, 6);
  });

  it("does not transport a rider through a wall or ceiling", () => {
    const wall = { x: 130, y: 250, w: 20, h: 200, blockId: -1 };
    const ceiling = { x: 0, y: 300, w: 300, h: 30, blockId: -1 };
    const w = createWorld(level({ solids: [wall, ceiling] }), TUNING, { x: 100, y: 356 });
    ride(w, 5, surface(3, 80, 160, 400));
    expect(groundOf(w.wizard)).toMatchObject({ kind: "prop", id: 3 });
    w.surfaces = [surface(3, 100, 180, 400, 20, 0)];
    step(w, [], FIXED_DT);
    expect(w.wizard.x + w.wizard.w).toBeLessThanOrEqual(wall.x + 1e-6);
    w.surfaces = [surface(3, 100, 180, 350, 0, -50)];
    step(w, [], FIXED_DT);
    expect(w.wizard.y).toBeGreaterThanOrEqual(ceiling.y + ceiling.h - 1e-6);
    expect(groundOf(w.wizard)?.kind).not.toBe("prop");
  });

  it("jumps off a prop in flight with its velocity added", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 356 });
    ride(world, 5, surface(3, 80, 160, 400));
    const { events } = ride(world, 2, surface(3, 80, 160, 400, 5, -4), (i) => (i === 1 ? [{ t: "jump", down: true }] : []));
    expect(events.some((e) => e.t === "jumped")).toBe(true);
    expect(onGround(world.wizard)).toBe(false);
    expect(world.wizard.vx).toBeCloseTo(300, 6); // the prop's 300 px/s sideways
    expect(world.wizard.vy).toBeLessThan(-TUNING.jumpSpeed + 1); // and its rise
  });

  it("falls when the prop under him goes (carried away, healed)", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 356 });
    ride(world, 5, surface(3, 80, 160, 400));
    world.surfaces = [];
    step(world, [], FIXED_DT);
    expect(onGround(world.wizard)).toBe(false);
  });

  it("walks off a prop's end", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 356 });
    ride(world, 5, surface(3, 80, 160, 400));
    ride(world, 30, surface(3, 80, 160, 400), () => [{ t: "move", x: 1 }]);
    expect(world.wizard.x).toBeGreaterThan(160);
    expect(onGround(world.wizard)).toBe(false);
  });

  it("drops through a prop with down, and doesn't land on it again", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 356 });
    ride(world, 5, surface(3, 80, 160, 400));
    ride(world, 20, surface(3, 80, 160, 400), (i) => (i === 0 ? [{ t: "crouch", down: true }] : []));
    expect(onGround(world.wizard)).toBe(false);
    expect(feet(world)).toBeGreaterThan(400);
  });

  it("passes up through a prop from below, then lands on it", () => {
    const world = createWorld(level({ platforms: [{ x0: 0, x1: 400, y: 500, blockId: 0, charStart: 0, charEnd: 9, kind: "line" }] }), TUNING, { x: 100, y: 456 });
    ride(world, 5, surface(3, 80, 160, 440));
    expect(groundOf(world.wizard)?.kind).toBe("platform");
    ride(world, 90, surface(3, 80, 160, 440), (i) => (i === 0 ? [{ t: "jump", down: true }] : []));
    expect(groundOf(world.wizard)).toEqual({ kind: "prop", id: 3 });
  });

  it("walks through a prop's side", () => {
    const world = createWorld(level({ platforms: [{ x0: 0, x1: 900, y: 500, blockId: 0, charStart: 0, charEnd: 9, kind: "line" }] }), TUNING, { x: 100, y: 456 });
    ride(world, 60, surface(3, 200, 260, 470), () => [{ t: "move", x: 1 }]);
    expect(world.wizard.x).toBeGreaterThan(300);
    expect(groundOf(world.wizard)?.kind).toBe("platform");
  });
});

describe("sloped props (ADR-024, decision 3)", () => {
  const TAN20 = Math.tan((20 * Math.PI) / 180);
  const TAN60 = Math.tan((60 * Math.PI) / 180);

  it("keeps the feet on a prop tilted 20° while walking up it: no gap over 1 px", () => {
    const ramp = edge(3, [80, 400], [380, 400 - 300 * TAN20]);
    const world = createWorld(level(), TUNING, { x: 100, y: 300 });
    ride(world, 40, ramp);
    expect(groundOf(world.wizard)).toEqual({ kind: "prop", id: 3 });
    let worst = 0;
    for (let i = 0; i < 50; i++) {
      world.surfaces = [ramp];
      step(world, [{ t: "move", x: 1 }], FIXED_DT);
      if (world.wizard.x + world.wizard.w / 2 > 370) break;
      expect(groundOf(world.wizard)).toEqual({ kind: "prop", id: 3 });
      worst = Math.max(worst, Math.abs(feet(world) - heightAt(ramp, world.wizard.x + world.wizard.w / 2)));
    }
    expect(worst).toBeLessThanOrEqual(1);
    expect(feet(world)).toBeLessThan(400 - 40); // he climbed
  });

  it("follows both segments of a tilted box's upper edge, over its highest corner", () => {
    const box = edge(4, [80, 420], [200, 380], [260, 400]);
    const world = createWorld(level(), TUNING, { x: 90, y: 300 });
    ride(world, 40, box);
    let worst = 0;
    for (let i = 0; i < 80 && world.wizard.x + world.wizard.w / 2 < 250; i++) {
      world.surfaces = [box];
      step(world, [{ t: "move", x: 1 }], FIXED_DT);
      expect(groundOf(world.wizard)).toEqual({ kind: "prop", id: 4 });
      worst = Math.max(worst, Math.abs(feet(world) - heightAt(box, world.wizard.x + world.wizard.w / 2)));
    }
    expect(worst).toBeLessThanOrEqual(1);
  });

  it("can't stand on a slope steeper than 50°: at 60° he slides off", () => {
    const steep = edge(5, [100, 400], [160, 400 - 60 * TAN60]);
    const floor = { x0: 0, x1: 2000, y: 500, blockId: 0, charStart: 0, charEnd: 9, kind: "line" } as const;
    const world = createWorld(level({ platforms: [floor] }), TUNING, { x: 121, y: 250 });
    ride(world, 120, steep);
    expect(groundOf(world.wizard)).toEqual({ kind: "platform", id: 0 });
    expect(feet(world)).toBeCloseTo(500, 6);
  });
});

describe("a slightly tilted box's corner", () => {
  // At a hair of tilt the edge runs from a bottom corner up the box's side, then along its top:
  // feet over the top corner stand on it, though their middle is past the edge's end (T8 seed 1).
  for (const side of [-1, 1] as const) {
    it(`feet reaching over its ${side < 0 ? "left" : "right"} top corner land on it, not on its side`, () => {
      const q = side < 0 ? edge(3, [199.4, 420], [200, 400], [400, 400.2]) : edge(3, [200, 400.2], [400, 400], [400.6, 420]);
      const x = side < 0 ? 200 - TUNING.wizardWidth + 4 : 400 - 4; // 4 px of his feet over the top, their middle past the corner
      const world = createWorld(level(), TUNING, { x, y: 300 });
      for (let i = 0; i < 60 && !onGround(world.wizard); i++) {
        world.surfaces = [q];
        step(world, [], FIXED_DT);
      }
      expect(groundOf(world.wizard)).toMatchObject({ kind: "prop", id: 3 });
      expect(Math.abs(feet(world) - 400)).toBeLessThan(0.5);
    });
  }
});

describe("thin rules", () => {
  it("are one-way: jumped up through from below, then stood on", () => {
    const rule = { x0: 0, x1: 600, y: 420, blockId: -1, charStart: 0, charEnd: 0, kind: "rule" } as const;
    const floor = { x0: 0, x1: 600, y: 500, blockId: 0, charStart: 0, charEnd: 9, kind: "line" } as const;
    const world = createWorld(level({ platforms: [rule, floor] }), TUNING, { x: 100, y: 456 });
    for (let i = 0; i < 5; i++) step(world, [], FIXED_DT);
    for (let i = 0; i < 90; i++) step(world, i === 0 ? [{ t: "jump", down: true }] : [], FIXED_DT);
    expect(groundOf(world.wizard)).toEqual({ kind: "platform", id: 0 });
    expect(feet(world)).toBeCloseTo(420, 6);
    expect(world.wizard.anchor).toBeNull(); // a rule holds no characters
  });
});

describe("the physics' prop surfaces", () => {
  const phys = () => createPhysics({ level: level({ platforms: [{ x0: 0, x1: 2000, y: 600, blockId: 0, charStart: 0, charEnd: 9, kind: "line" }] }), physics: { ...PHYS, throwSpin: 0 }, gravityPx: TUNING.gravity, rng: seededRng(1) });
  it("gives each uncarried prop's top edge, with how it moved this step", () => {
    const p = phys();
    const a = p.addProp({ kind: "word", x: 300, y: 200, w: 80, h: 20 })!;
    p.throwProp(a, 0, 0);
    p.step();
    const [s] = p.surfaces();
    const st = p.prop(a);
    expect(s!.id).toBe(a);
    expect(top(s!)).toBeLessThanOrEqual(st.y - 10 + 1e-6);
    expect(s!.dy).toBeGreaterThan(0); // falling
    expect(s!.edge.at(-1)![0] - s!.edge[0]![0]).toBeGreaterThanOrEqual(80 - 1e-6);
    const b = p.addProp({ kind: "word", x: 600, y: 200, w: 80, h: 20 })!;
    p.carry(b, 600, 150);
    p.step();
    expect(p.surfaces().map((q) => q.id)).toEqual([a]); // a carried prop isn't a surface
  });
  it("gives a tilted prop's upper edge as two segments split at its highest corner; a flat one as one", () => {
    const p = phys();
    const flat = p.addProp({ kind: "word", x: 300, y: 200, w: 80, h: 20 })!;
    const tilted = p.addProp({ kind: "word", x: 700, y: 200, w: 80, h: 20 })!;
    p.placeProp(flat, 300, 200);
    p.placeProp(tilted, 700, 200, (20 * Math.PI) / 180);
    const [a, b] = p.surfaces();
    expect(a!.edge).toHaveLength(2);
    expect(a!.edge[0]![1]).toBeCloseTo(a!.edge[1]![1], 6);
    expect(b!.edge).toHaveLength(3);
    const ys = b!.edge.map(([, y]) => y);
    expect(Math.min(...ys)).toBe(ys[1]); // the middle point is the highest corner
    expect(b!.edge[0]![0]).toBeLessThan(b!.edge[1]![0]);
    expect(b!.edge[1]![0]).toBeLessThan(b!.edge[2]![0]);
    // The long side rises at 20°.
    const [l, m] = [b!.edge[0]!, b!.edge[1]!];
    const slopes = [Math.abs((m[1] - l[1]) / (m[0] - l[0])), Math.abs((b!.edge[2]![1] - m[1]) / (b!.edge[2]![0] - m[0]))];
    expect(Math.min(...slopes)).toBeCloseTo(Math.tan((20 * Math.PI) / 180), 6);
  });

  it("his weight wakes a resting prop (ADR-029, decision 5)", () => {
    const p = phys();
    const a = p.addProp({ kind: "word", x: 300, y: 560, w: 80, h: 20 })!;
    p.throwProp(a, 0, 0);
    for (let i = 0; i < 240; i++) p.step();
    expect(p.prop(a).sleeping).toBe(true);
    p.bear({ id: a, massKg: 70, points: [{ x: 280, y: 550 }, { x: 320, y: 550 }] });
    p.step();
    expect(p.prop(a).sleeping).toBe(false);
  });
});

describe("U3.4c hollow fixture platforms", () => {
  const fixture = (key: string, x0: number, x1: number, y: number, id=7): PropSurface =>
    ({ ...surface(id,x0,x1,y), fixture:key });
  const shell = () => [fixture("left",80,88,300),fixture("right",172,180,300),
    fixture("base0",80,130,400),fixture("base1",130,180,400)];
  it("falls through the real opening, stands inside, and walks across a tiled base without falling",()=>{
    const w=createWorld(level(),TUNING,{x:100,y:220});
    w.surfaces=shell();
    for(let i=0;i<60;i++) step(w,[],FIXED_DT);
    expect(feet(w)).toBeCloseTo(400);
    expect(groundOf(w.wizard)).toEqual({kind:"prop",id:7,fixture:"base0"});
    for(let i=0;i<12;i++) step(w,i===0?[{t:"move",x:1}]:[],FIXED_DT);
    expect(feet(w)).toBeCloseTo(400);
    expect(groundOf(w.wizard)).toEqual({kind:"prop",id:7,fixture:"base1"});
    expect(w.wizard.x).toBeGreaterThan(130);
  });
  it("drops through the lid but lands on the lower fixture of that same prop",()=>{
    const w=createWorld(level(),TUNING,{x:120,y:220});
    w.surfaces=[...shell(),fixture("lid0",80,130,300),fixture("lid1",130,180,300)];
    for(let i=0;i<50;i++) step(w,[],FIXED_DT);
    expect(feet(w)).toBeCloseTo(300);
    step(w,[{t:"crouch",down:true}],FIXED_DT);
    for(let i=0;i<50;i++) step(w,[],FIXED_DT);
    expect(feet(w)).toBeCloseTo(400);
    expect(groundOf(w.wizard)).toMatchObject({kind:"prop",id:7});
  });
  it("holds and climbs a moving fixture ledge, preserving the fixture identity", () => {
    const w=createWorld(level(),TUNING,{x:100-TUNING.wizardWidth,y:285});
    w.surfaces=[fixture("ledge",100,180,300)];
    w.wizard.vy=900;
    step(w,[],FIXED_DT);
    expect(w.wizard.contact).toMatchObject({kind:"ledge",surface:{kind:"prop",id:7,fixture:"ledge"}});
    w.surfaces=[fixture("ledge",104,184,302,9)];
    step(w,[],FIXED_DT);
    expect(w.wizard.contact).toMatchObject({kind:"ledge",surface:{id:9,fixture:"ledge"}});
    expect(w.wizard.x+w.wizard.w).toBeCloseTo(104);
    expect(w.wizard.y).toBeCloseTo(302);
    step(w,[{t:"jump",down:true}],FIXED_DT);
    expect(groundOf(w.wizard)).toEqual({kind:"prop",id:9,fixture:"ledge"});
    expect(feet(w)).toBeCloseTo(302);
  });

  it("retains footing on a fixture which moves into a new body after a split",()=>{
    const w=createWorld(level(),TUNING,{x:100,y:350});
    w.surfaces=shell();
    for(let i=0;i<30;i++) step(w,[],FIXED_DT);
    expect(groundOf(w.wizard)).toMatchObject({id:7,fixture:"base0"});
    w.surfaces=[fixture("base0",80,130,400,9)];
    step(w,[],FIXED_DT);
    expect(groundOf(w.wizard)).toEqual({kind:"prop",id:9,fixture:"base0"});
    expect(feet(w)).toBeCloseTo(400);
  });
});
