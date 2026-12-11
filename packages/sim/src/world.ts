// The engine step (extension doc, Section 5.6) and the wizard movement controller
// (Section 5.7). No DOM, no I/O, no clocks, no randomness: the same level, tuning
// and commands always give the same result on the same runtime.
//
// Controller rules: an axis-aligned box, not a physics body; coyote time, jump
// buffering and variable jump height; heavier gravity falling than rising; a run-up
// from walk to run speed; air jumps (airJumps); one-way platforms, with down (alone
// or with jump) to drop through; box collision with solids; in preset C, line platforms are passed
// through while falling faster than fallThroughSpeed; speed capped at 511 em/s
// (ADR-001 ruling). Props are one-way, moving surfaces (ADR-023, decision 3): the
// caller hands over this step's prop surfaces (after Planck's step) in
// world.surfaces; standing on one carries the wizard with it, a jump adds its
// velocity, and walking into its side or rising into it from below passes through.
// Walls (ADR-025, B1): a solid's side or the level's left or right edge. Holding
// toward one in the air slides down it no faster than wallSlideSpeed; a jump kicks
// off it at wallJumpAngle, gives the air jumps back and, for wallJumpLock, ignores
// sideways input and won't catch that wall again. Coyote time and jump buffering
// apply to wall jumps too. Text lines, one-way platforms and props aren't walls.

import type { Tuning } from "@webwiz/content";
import { SPEED_CAP_EM_S, type Command } from "@webwiz/protocol";
import { anchorOn, type GroundAnchor } from "./anchor.js";
import type { Level, Platform } from "./level.js";

/** The fixed simulation step: 60 Hz (Section 5.6). */
export const FIXED_DT = 1 / 60;

/** Player input, as discrete changes (so the command log stays small and replayable); the vocabulary is protocol's. */
export type { Command };

/**
 * A prop's top edge as a surface for the wizard (ADR-023, decision 3): the top of its
 * rotated box's bounds, document px, and how it moved this step.
 */
export type PropSurface = {
  id: number;
  /**
   * The upper edge now, left to right, px: two points for a level prop, three for a
   * tilted one (split at its highest corner; ADR-024, decision 3).
   */
  edge: readonly (readonly [number, number])[];
  /** Its centre's move this step, px: the edge at the step's start was `edge` moved back by it. */
  dx: number;
  dy: number;
  /** Velocity, px/s. */
  vx: number;
  vy: number;
};

/** Slopes steeper than this can't be stood on: the wizard slides off (ADR-024, decision 3). */
export const MAX_SLOPE = Math.tan((50 * Math.PI) / 180);
/** How fast a too-steep slope pushes the wizard off it, sideways, px/s. */
const SLIDE_PX_S = 160;

/** landedOnProp: the caller pushes that prop down a little (physics.push), so it wobbles. */
export type StepEvent = { t: "jumped" } | { t: "landed" } | { t: "landedOnProp"; prop: number; speed: number };

export type Ground = { kind: "platform"; id: number } | { kind: "solid"; id: number } | { kind: "prop"; id: number } | { kind: "floor" };

export type Wizard = {
  /** Top-left corner, document px. */
  x: number;
  y: number;
  w: number;
  h: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  onGround: boolean;
  ground: Ground | null;
  /** Seconds left in which a jump still works after leaving the ground. */
  coyote: number;
  /** Seconds left in which a jump press is remembered. */
  jumpBuffer: number;
  /** Seconds one direction has been held (the run-up from walkSpeed to runSpeed). */
  runHeld: number;
  /** Air jumps left before landing again. */
  airJumpsLeft: number;
  /** A platform being dropped through (down), ignored until the wizard is below it. */
  droppingThrough: number | null;
  /** A prop being dropped through (down), ignored until the wizard is below its top. */
  droppingProp: number | null;
  /** The wall the wizard is on, in the air and holding toward it: −1 on his left, 1 on his right, 0 none (ADR-025). */
  wall: -1 | 0 | 1;
  /** The side of the last wall touched: a wall jump kicks away from it. */
  wallSide: -1 | 1;
  /** Seconds left in which a jump still kicks off the last wall touched. */
  wallCoyote: number;
  /** Seconds left of a wall jump's lock: sideways input ignored, and the wall left not caught again. */
  wallLock: number;
  anchor: GroundAnchor | null;
};

export type World = {
  level: Level;
  tuning: Tuning;
  wizard: Wizard;
  held: { x: -1 | 0 | 1; jump: boolean; crouch: boolean };
  /** This step's prop surfaces, set by the caller before each step (none when there are no props). */
  surfaces: readonly PropSurface[];
};

export const createWorld = (level: Level, tuning: Tuning, spawn: { x: number; y: number }): World => ({
  level,
  tuning,
  wizard: {
    x: spawn.x,
    y: spawn.y,
    w: tuning.wizardWidth,
    h: tuning.wizardHeight,
    vx: 0,
    vy: 0,
    facing: 1,
    onGround: false,
    ground: null,
    coyote: 0,
    jumpBuffer: 0,
    runHeld: 0,
    airJumpsLeft: tuning.airJumps,
    droppingThrough: null,
    droppingProp: null,
    wall: 0,
    wallSide: 1,
    wallCoyote: 0,
    wallLock: 0,
    anchor: null,
  },
  held: { x: 0, jump: false, crouch: false },
  surfaces: [],
});

const approach = (value: number, target: number, delta: number) =>
  value < target ? Math.min(target, value + delta) : Math.max(target, value - delta);
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Feet overlap a horizontal span (strictly: touching edges don't count). */
const feetOver = (w: Wizard, x0: number, x1: number) => w.x < x1 && w.x + w.w > x0;

/**
 * Whether a platform holds the wizard up: his feet over it, and, where a hole cuts it
 * (ADR-023), the middle of his feet (holeFeetFraction of his width) over what's left.
 * A gap narrower than that box can't fit under it, so it's walked over.
 */
const holds = (world: World, p: Platform): boolean => {
  const { wizard: w, level, tuning } = world;
  if (!feetOver(w, p.x0, p.x1)) return false;
  if (!level.holed(p)) return true;
  const half = (w.w * tuning.holeFeetFraction) / 2;
  const mid = w.x + w.w / 2;
  return level.piecesOf(p).some(([a, b]) => mid - half < b && mid + half > a);
};

const landable = (world: World, p: Platform): boolean => {
  const { wizard: w, tuning } = world;
  if (p.id === w.droppingThrough) return false;
  return !(tuning.density === "C" && p.kind === "line" && w.vy > tuning.fallThroughSpeed);
};

const surfaceOf = (world: World, id: number): PropSurface | undefined => world.surfaces.find((q) => q.id === id);

/**
 * Where the wizard's feet meet a prop's upper edge: the segment under the foot centre
 * (kept to the edge's ends while the feet still overlap it). Null when the feet aren't
 * over it; `steep` when that segment is too steep to stand on (its downhill side: −1 or 1).
 */
const footing = (w: Wizard, q: PropSurface): { y: number; steep: -1 | 0 | 1 } | null => {
  const first = q.edge[0];
  const last = q.edge[q.edge.length - 1];
  if (!first || !last || !feetOver(w, first[0], last[0])) return null;
  const x = clamp(w.x + w.w / 2, first[0], last[0]);
  for (let i = 1; i < q.edge.length; i++) {
    const [ax, ay] = q.edge[i - 1]!;
    const [bx, by] = q.edge[i]!;
    if (x > bx && i < q.edge.length - 1) continue;
    const slope = bx > ax ? (by - ay) / (bx - ax) : 0;
    const y = ay + slope * (x - ax);
    return { y, steep: Math.abs(slope) > MAX_SLOPE ? (slope > 0 ? -1 : 1) : 0 };
  }
  return null;
};

/**
 * How far apart feet and a surface may be and still touch. Landing sets y = surface − h,
 * and (surface − h) + h doesn't always give the surface back exactly in floating point
 * (10.7 − 44 + 44 ≠ 10.7), so exact comparisons would drop the wizard through.
 */
const TOUCH_PX = 1e-6;

/**
 * Whether a wall touches the wizard's side (−1 left, 1 right): the level's edge, or a
 * solid's side beside him that overlaps his height.
 */
const touchesWall = (world: World, side: -1 | 1): boolean => {
  const { wizard: w, level } = world;
  const edge = side === 1 ? w.x + w.w : w.x;
  if (side === 1 ? edge >= level.width - TOUCH_PX : edge <= TOUCH_PX) return true;
  return level
    .solidsIn(edge - TOUCH_PX, w.y, edge + TOUCH_PX, w.y + w.h)
    .some((s) => Math.abs((side === 1 ? s.x : s.x + s.w) - edge) <= TOUCH_PX && w.y < s.y + s.h - TOUCH_PX && w.y + w.h > s.y + TOUCH_PX);
};

/** What the wizard is standing on right now, if anything. */
const supportAt = (world: World): Ground | null => {
  const { wizard: w, level } = world;
  const feet = w.y + w.h;
  if (feet >= level.height) return { kind: "floor" };
  const touches = (y: number) => Math.abs(y - feet) <= TOUCH_PX;
  const p = level
    .platformsIn(w.x, feet - TOUCH_PX, w.x + w.w, feet + TOUCH_PX)
    .find((q) => touches(q.y) && holds(world, q) && q.id !== w.droppingThrough);
  if (p) return { kind: "platform", id: p.id };
  const s = level.solidsIn(w.x, feet - TOUCH_PX, w.x + w.w, feet + TOUCH_PX).find((q) => touches(q.y) && feetOver(w, q.x, q.x + q.w));
  return s ? { kind: "solid", id: s.id } : null;
};

export const step = (world: World, commands: readonly Command[], dt: number): StepEvent[] => {
  const { wizard: w, tuning: t, level, held } = world;
  const events: StepEvent[] = [];

  // 1. Input → held state; a jump press is buffered, an early release cuts the jump.
  let pressed = false;
  let crouchPressed = false;
  for (const c of commands) {
    if (c.t === "move") {
      if (c.x !== held.x) w.runHeld = 0; // a new direction (or none) starts the run-up again
      held.x = c.x;
    } else if (c.t === "crouch") {
      if (c.down && !held.crouch) crouchPressed = true;
      held.crouch = c.down;
    } else if (c.t === "jump") {
      if (c.down && !held.jump) pressed = true;
      if (!c.down && held.jump && w.vy < 0) w.vy *= t.jumpCut;
      held.jump = c.down;
    }
  }
  w.jumpBuffer = pressed ? t.jumpBuffer : Math.max(0, w.jumpBuffer - dt);
  w.coyote = w.onGround ? t.coyoteTime : Math.max(0, w.coyote - dt);
  w.wallCoyote = w.wall !== 0 ? t.coyoteTime : Math.max(0, w.wallCoyote - dt);
  w.wallLock = w.wallLock - dt > 1e-9 ? w.wallLock - dt : 0; // no float remainder past the step it ends on

  // 2. Drop through a platform (a down press; down does nothing else, ADR-024 decision 1), or jump.
  const dropThrough = () => {
    if (w.ground?.kind === "prop") w.droppingProp = w.ground.id;
    else if (w.ground?.kind === "platform") w.droppingThrough = w.ground.id;
    else return; // the page bottom and solids hold
    w.onGround = false;
    w.ground = null;
    w.coyote = 0;
  };
  if (crouchPressed && w.onGround) dropThrough();
  if (w.jumpBuffer > 0) {
    const jump = () => {
      const under = w.onGround && w.ground?.kind === "prop" ? surfaceOf(world, w.ground.id) : undefined;
      w.vy = held.jump ? -t.jumpSpeed : -t.jumpSpeed * t.jumpCut; // a buffered press already released jumps low
      if (under) {
        w.vx += under.vx; // jumping off a moving prop keeps its motion
        w.vy += Math.min(0, under.vy);
      }
      w.onGround = false;
      w.ground = null;
      w.coyote = 0;
      w.wallCoyote = 0; // a ground jump leaves any wall behind
      w.jumpBuffer = 0;
      events.push({ t: "jumped" });
    };
    const wallJump = () => {
      const side = w.wallSide;
      const angle = (t.wallJumpAngle * Math.PI) / 180;
      w.vx = -side * t.wallJumpSpeed * Math.cos(angle);
      w.vy = -t.wallJumpSpeed * Math.sin(angle) * (held.jump ? 1 : t.jumpCut);
      w.facing = side === 1 ? -1 : 1;
      w.wall = 0;
      w.wallCoyote = 0;
      w.wallLock = t.wallJumpLock;
      w.coyote = 0;
      w.jumpBuffer = 0;
      w.airJumpsLeft = t.airJumps;
      events.push({ t: "jumped" });
    };
    if (w.onGround || w.coyote > 0) jump();
    else if (w.wall !== 0 || w.wallCoyote > 0) wallJump();
    else if (pressed && w.airJumpsLeft > 0) {
      w.airJumpsLeft--;
      jump();
    }
  }

  // 3. Velocity: run, friction, gravity; then the caps. A wall jump's lock ignores steering.
  if (held.x !== 0 && w.wallLock === 0) {
    w.runHeld += dt;
    const ramp = t.runRampTime > 0 ? Math.min(1, w.runHeld / t.runRampTime) : 1;
    const top = t.walkSpeed + (t.runSpeed - t.walkSpeed) * ramp;
    w.vx = approach(w.vx, held.x * top, (w.onGround ? t.groundAccel : t.airAccel) * dt);
    w.facing = held.x;
  } else if (w.onGround) {
    w.vx = approach(w.vx, 0, t.groundFriction * dt);
  }
  if (!w.onGround) w.vy = Math.min(w.vy + t.gravity * (w.vy >= 0 ? t.fallGravityMultiplier : 1) * dt, t.maxFallSpeed);
  if (w.wall !== 0 && held.x === w.wall) w.vy = Math.min(w.vy, t.wallSlideSpeed); // a wall slide
  const cap = SPEED_CAP_EM_S * level.contentEmPx;
  w.vx = clamp(w.vx, -cap, cap);
  w.vy = clamp(w.vy, -cap, cap);

  // 4. Move horizontally; solids and the page edges stop the wizard. A prop he stands on carries him first.
  if (w.onGround && w.ground?.kind === "prop") {
    const under = surfaceOf(world, w.ground.id);
    if (under) w.x = clamp(w.x + under.dx, 0, level.width - w.w);
  }
  let nx = w.x + w.vx * dt;
  for (const s of level.solidsIn(Math.min(w.x, nx), w.y, Math.max(w.x, nx) + w.w, w.y + w.h)) {
    if (!(w.y < s.y + s.h - TOUCH_PX && w.y + w.h > s.y + TOUCH_PX)) continue; // standing on it, or under it, isn't a side hit
    if (w.vx > 0 && w.x + w.w <= s.x && nx + w.w > s.x) nx = s.x - w.w;
    else if (w.vx < 0 && w.x >= s.x + s.w && nx < s.x + s.w) nx = s.x + s.w;
  }
  const clampedX = clamp(nx, 0, level.width - w.w);
  if (clampedX !== nx || nx !== w.x + w.vx * dt) w.vx = 0;
  w.x = clampedX;

  // 5. Still supported after moving sideways? Walking off an edge starts a fall.
  if (w.onGround && w.ground?.kind === "prop") {
    const under = surfaceOf(world, w.ground.id);
    const foot = under ? footing(w, under) : null;
    if (foot && foot.steep === 0) w.y = foot.y - w.h; // it moved, or he walked along its slope: so does he
    else {
      if (foot) w.vx += foot.steep * SLIDE_PX_S; // too steep: he slides off, downhill
      w.onGround = false;
      w.ground = null;
      if (under) w.droppingProp = under.id; // and falls past it rather than landing on it again
    }
  } else if (w.onGround) {
    const support = supportAt(world);
    if (support) w.ground = support;
    else {
      w.onGround = false;
      w.ground = null;
    }
  }

  // 6. Move vertically: ceilings stop a rise; a fall lands on the highest thing crossed.
  if (!w.onGround) {
    const feet = w.y + w.h;
    let ny = w.y + w.vy * dt;
    if (w.vy < 0) {
      for (const s of level.solidsIn(w.x, ny, w.x + w.w, w.y)) {
        if (feetOver(w, s.x, s.x + s.w) && w.y >= s.y + s.h && ny < s.y + s.h) {
          ny = s.y + s.h;
          w.vy = 0;
        }
      }
    } else {
      const newFeet = ny + w.h;
      let land: { y: number; ground: Ground } | null = newFeet >= level.height ? { y: level.height, ground: { kind: "floor" } } : null;
      for (const p of level.platformsIn(w.x, feet - TOUCH_PX, w.x + w.w, newFeet)) {
        if (feet <= p.y + TOUCH_PX && newFeet >= p.y && holds(world, p) && landable(world, p) && (!land || p.y < land.y)) {
          land = { y: p.y, ground: { kind: "platform", id: p.id } };
        }
      }
      for (const s of level.solidsIn(w.x, feet - TOUCH_PX, w.x + w.w, newFeet)) {
        if (feet <= s.y + TOUCH_PX && newFeet >= s.y && feetOver(w, s.x, s.x + s.w) && (!land || s.y < land.y)) {
          land = { y: s.y, ground: { kind: "solid", id: s.id } };
        }
      }
      let onProp: PropSurface | null = null;
      for (const q of world.surfaces) {
        if (q.id === w.droppingProp) continue;
        const foot = footing(w, q);
        if (!foot || foot.steep !== 0) continue; // too steep to land on
        if (feet <= foot.y - q.dy + TOUCH_PX && newFeet >= foot.y && (!land || foot.y < land.y)) {
          land = { y: foot.y, ground: { kind: "prop", id: q.id } };
          onProp = q;
        }
      }
      if (land && land.ground.kind !== "prop") onProp = null;
      if (land) {
        if (onProp) events.push({ t: "landedOnProp", prop: onProp.id, speed: Math.max(0, w.vy - onProp.vy) });
        ny = land.y - w.h;
        w.vy = 0;
        w.onGround = true;
        w.ground = land.ground;
        w.airJumpsLeft = t.airJumps;
        w.wallCoyote = 0; // landing ends any wall's coyote time and a wall jump's lock
        w.wallLock = 0;
        events.push({ t: "landed" });
      }
    }
    w.y = ny;
  }

  // 7. A platform being dropped through is cleared once the wizard is below it.
  if (w.droppingThrough !== null) {
    const through = level.platforms[w.droppingThrough];
    if (!through || w.y + w.h > through.y) w.droppingThrough = null;
  }

  if (w.droppingProp !== null) {
    const through = surfaceOf(world, w.droppingProp);
    const below = through ? Math.max(...through.edge.map(([, y]) => y)) : 0;
    if (!through || w.y + w.h > below + TOUCH_PX) w.droppingProp = null; // below its lowest point
  }

  // 8. On a wall: in the air, holding toward a wall that touches his side (not the one a wall jump just left).
  const toward = held.x;
  w.wall = !w.onGround && toward !== 0 && !(w.wallLock > 0 && toward === w.wallSide) && touchesWall(world, toward) ? toward : 0;
  if (w.wall !== 0) w.wallSide = w.wall;

  // 9. The ground anchor: which characters the wizard stands on.
  const ground = w.ground;
  const on = ground?.kind === "platform" ? (level.platforms[ground.id] as Platform) : null;
  w.anchor = on && on.kind !== "rule" ? anchorOn(on, w.x + w.w / 2) : null; // a rule holds no characters

  return events;
};
