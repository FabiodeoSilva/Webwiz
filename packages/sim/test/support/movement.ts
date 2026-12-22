// Shared by the ADR-025 decision 4 tests: the tests' own tuning (so they don't move
// when the owner retunes content), a level builder and a stepper.
import type { Tuning } from "@webwiz/content";
import { FIXED_DT, buildLevel, step, type Command, type LevelInput, type StepEvent, type World } from "../../src/index.js";

export const TUNING: Tuning = {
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
  fallGravityMultiplier: 1.7,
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

export const level = (input: Partial<LevelInput> = {}) => buildLevel({ platforms: [], solids: [], width: 2000, height: 3000, contentEmPx: 14, ...input });

/** Steps for `seconds`, the commands on the first step only. */
export const run = (world: World, seconds: number, commands: Command[] = []): StepEvent[] => {
  const events: StepEvent[] = [];
  const steps = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < steps; i++) events.push(...step(world, i === 0 ? commands : [], FIXED_DT));
  return events;
};

/** Steps until `done`, at most `seconds`. */
export const until = (world: World, done: () => boolean, seconds = 3, commands: Command[] = []): void => {
  for (let i = 0; i < seconds / FIXED_DT && !done(); i++) step(world, i === 0 ? commands : [], FIXED_DT);
};
