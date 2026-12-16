// The constraint table (ADR-025, decision 4) and the check every sim test runs after
// each step (test/support/setup.ts).
import { describe, expect, it } from "vitest";
import { FIXED_DT, createWorld, step, type Wizard } from "../src/index.js";
import { illegal } from "./support/legal.js";
import { TUNING, level } from "./support/movement.js";

const wizard = (over: Partial<Wizard>): Wizard => ({ ...createWorld(level(), TUNING, { x: 0, y: 0 }).wizard, ...over });
const GROUND = { kind: "ground", surface: { kind: "floor" } } as const;
const WALL = { kind: "wall", side: 1, surface: { kind: "edge" } } as const;
const LEDGE = { kind: "ledge", side: 1, surface: { kind: "solid", id: 0 }, edge: null, corner: { x: 0, y: 0 } } as const;
const AIR = { kind: "air" } as const;

describe("the constraint table (ADR-025, decision 4)", () => {
  const legal: [string, Partial<Wizard>][] = [
    ["ground, stand, walk", { contact: GROUND }],
    ["ground, stand, sprint", { contact: GROUND, locomotion: "sprint" }],
    ["ground, crouch, walk", { contact: GROUND, posture: "crouch" }],
    ["ground, crouch, slide", { contact: GROUND, posture: "crouch", locomotion: "slide" }],
    ["wall, stand, walk, carrying", { contact: WALL, hands: "carrying" }],
    ["ledge, stand, walk, carrying", { contact: LEDGE, hands: "carrying" }],
    ["air, stand, walk", { contact: AIR }],
    ["air, stand, sprint", { contact: AIR, locomotion: "sprint" }],
  ];
  it.each(legal)("allows %s", (_, over) => expect(illegal(wizard(over))).toBeNull());

  const bad: [string, Partial<Wizard>][] = [
    ["sliding standing up", { contact: GROUND, locomotion: "slide" }],
    ["sprinting crouched", { contact: GROUND, posture: "crouch", locomotion: "sprint" }],
    ["crouching on a wall", { contact: WALL, posture: "crouch" }],
    ["sprinting on a wall", { contact: WALL, locomotion: "sprint" }],
    ["crouching on a ledge", { contact: LEDGE, posture: "crouch" }],
    ["sliding from a ledge", { contact: LEDGE, locomotion: "slide" }],
    ["sprinting crouched in the air", { contact: AIR, posture: "crouch", locomotion: "sprint" }],
    ["sliding in the air", { contact: AIR, locomotion: "slide" }],
    ["a third hand state", { hands: "juggling" as Wizard["hands"] }],
    ["moving while hanging", { contact: LEDGE, vy: 10 }],
    ["a negative timer", { wallLock: -0.01 }],
    ["a NaN timer", { coyote: NaN }],
    ["a fractional air jump", { airJumpsLeft: 0.5 }],
    ["a ground anchor in the air", { contact: AIR, anchor: { blockId: 0, charOffset: 0 } }],
    ["a wall with no side", { contact: { kind: "wall", side: 0 as 1, surface: { kind: "edge" } } }],
  ];
  it.each(bad)("rejects %s", (_, over) => expect(illegal(wizard(over))).not.toBeNull());

  it("runs after every step of every sim test: an illegal state fails the step that leaves it", () => {
    const world = createWorld(level(), TUNING, { x: 100, y: 100 });
    world.wizard.hands = "juggling" as Wizard["hands"]; // the controller never touches hands, so it stays illegal
    expect(() => step(world, [], FIXED_DT)).toThrow(/illegal wizard state/);
  });
});
