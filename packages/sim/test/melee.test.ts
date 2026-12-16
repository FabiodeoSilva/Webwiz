import { describe, expect, it } from "vitest";
import { FIXED_DT, createMelee, createSwarm, createWorld, step, stepMelee, meleePoint, type Bug, type SolidInput } from "../src/index.js";
import { TUNING, level } from "./support/movement.js";
import type { Command } from "@webwiz/protocol";

const scene = (solids: SolidInput[] = []) => {
  const world = createWorld(level({ width: 800, height: 800, platforms: [{ x0: 0, x1: 800, y: 600, blockId: 0, charStart: 0, charEnd: 10, kind: "line" }], solids }), { ...TUNING, wizardWidth: 54 }, { x: 200, y: 600 - TUNING.wizardHeight });
  step(world, [], FIXED_DT);
  world.wizard.facing = 1;
  const swarm = createSwarm(TUNING);
  const melee = createMelee();
  const bug = (id: number, dx = 0, dy = 0): Bug => {
    const p = meleePoint(world.wizard, 1);
    return { id, x: p.x - 7 + dx, y: p.y - 4 + dy, w: 14, h: 8, dir: -1, falling: false, platform: 0, vy: 0 };
  };
  const tick = (commands: Command[] = [], enabled = true) => stepMelee(world, swarm, melee, commands, FIXED_DT, enabled);
  const windup = () => { tick([{ t: "kick" }]); for (let i = 1; i < 5; i++) tick(); };
  return { world, swarm, melee, bug, tick, windup };
};

describe("grounded melee", () => {
  it("hits only at contact, then cannot hit again in recovery", () => {
    const s = scene();
    s.swarm.bugs.push(s.bug(1), s.bug(2));
    s.windup();
    expect(s.swarm.bugs.length).toBe(2);
    expect(s.tick()?.id).toBe(1);
    for (let i = 0; i < 10; i++) expect(s.tick([{ t: "kick" }])).toBeNull();
    expect(s.swarm.bugs.map(b => b.id)).toEqual([2]);
    expect(s.melee.active).toBeNull();
  });
  it("misses behind, out of range, or on another level; does not invent a hit later", () => {
    const s = scene();
    s.swarm.bugs.push(s.bug(1, -75), s.bug(2, 50), s.bug(3, 0, -25));
    s.windup();
    expect(s.tick()).toBeNull();
    s.swarm.bugs.push(s.bug(4));
    expect(s.tick()).toBeNull();
    expect(s.swarm.bugs.length).toBe(4);
  });
  it("chooses the nearest foe and the lower ID on a tie regardless of array order", () => {
    const s = scene();
    s.swarm.bugs.push(s.bug(9), s.bug(3), s.bug(1, 8));
    s.windup();
    expect(s.tick()?.id).toBe(3);
  });
  it("interrupts when Jay leaves ground, turns, or a portal action starts", () => {
    for (const interrupt of ["air", "turn", "portal"] as const) {
      const s = scene();
      s.swarm.bugs.push(s.bug(1));
      s.windup();
      if (interrupt === "air") s.world.wizard.contact = { kind: "air" };
      if (interrupt === "turn") s.world.wizard.facing = -1;
      expect(s.tick([], interrupt !== "portal")).toBeNull();
      expect(s.melee.active).toBeNull();
      expect(s.swarm.bugs.length).toBe(1);
    }
  });
  it("can hit a spider with the same contact rules", () => {
    const s = scene();
    const b = s.bug(3);
    s.swarm.spiders.push({ id: b.id, x: b.x, y: b.y, w: 12, h: 10, mode: "crawl", ax: 0, ay: 0, len: 0, line: 0, wall: null, dir: 1, vy: 0 });
    s.windup();
    expect(s.tick()?.id).toBe(3);
    expect(s.swarm.spiders.length).toBe(0);
  });
  it("does not start while in the air", () => {
    const s = scene();
    s.world.wizard.contact = { kind: "air" };
    expect(s.tick([{ t: "kick" }])).toBeNull();
    expect(s.melee.active).toBeNull();
  });
  it("cannot hit through a solid wall", () => {
    const s = scene();
    const p = meleePoint(s.world.wizard, 1);
    // Inject only the wall query to isolate shielding from controller collision.
    s.world.level.addSolids([{ x: p.x - 4, y: p.y - 20, w: 2, h: 25, blockId: 0 }]);
    s.swarm.bugs.push(s.bug(1));
    s.windup();
    expect(s.tick()).toBeNull();
    expect(s.swarm.bugs.length).toBe(1);
  });
});
