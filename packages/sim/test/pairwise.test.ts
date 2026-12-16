// ADR-025, decision 4, "Tests": every legal combination the controller can be in today
// (posture "stand" and locomotion "walk" until B4) × both hands × every input in the
// transition table × every surface event, one step each, checked against the table's
// result row. assertLegal runs after the step too (test/support/setup.ts).
import { describe, expect, it } from "vitest";
import { FIXED_DT, buildLevel, createWorld, detach, reanchor, step, type Command, type Contact, type Hands, type LevelInput, type StepEvent, type World } from "../src/index.js";
import { TUNING, until } from "./support/movement.js";

/** BOX: a solid on the floor, its top-left corner at (500, 2000). LINE: a line at y 1500. OTHER: a solid far away. */
const BOX = { x: 500, y: 2000, w: 100, h: 1000, blockId: 0, source: 1 };
const OTHER = { x: 1500, y: 2500, w: 100, h: 500, blockId: 1, source: 2 };
const LINE = { x0: 100, x1: 400, y: 1500, blockId: 2, charStart: 0, charEnd: 30, kind: "line" as const };
const INPUT: LevelInput = { platforms: [LINE], solids: [BOX, OTHER], width: 2000, height: 3000, contentEmPx: 14 };
/** The level again without BOX and LINE: a reflow that loses them. */
const LOST: LevelInput = { ...INPUT, platforms: [], solids: [OTHER] };

type State = "groundLine" | "groundSolid" | "wall" | "ledge" | "air";
type Input = "none" | "W" | "S" | "A" | "D" | "W+S";
type Event = "none" | "ownGone" | "otherGone" | "reflow" | "reflowLost" | "moved";

/** Builds each state for real (falling into it), not by setting fields. */
const enter = (state: State, hands: Hands): World => {
  const world = createWorld(buildLevel(INPUT), TUNING, { x: 0, y: 0 });
  const w = world.wizard;
  w.hands = hands;
  const at = (x: number, y: number, hold: Command[] = []) => {
    detach(w);
    Object.assign(w, { x, y, vx: 0, vy: 0 });
    step(world, hold, FIXED_DT);
  };
  if (state === "groundLine") at(200, 1500 - 44);
  else if (state === "groundSolid") at(540, 2000 - 44);
  else if (state === "wall") at(482, 2300, [{ t: "move", x: 1 }]); // beside BOX's side, holding toward it
  else if (state === "ledge") at(482, 1950);
  else at(1000, 500);
  until(world, () => (state === "ledge" ? w.contact.kind === "ledge" : true), 1);
  const kind = state.startsWith("ground") ? "ground" : state;
  expect(w.contact.kind).toBe(kind);
  w.coyote = state.startsWith("ground") ? TUNING.coyoteTime : 0; // as each state is in play
  return world;
};

const COMMANDS: Record<Input, Command[]> = {
  none: [],
  W: [{ t: "jump", down: true }],
  S: [{ t: "crouch", down: true }],
  A: [{ t: "move", x: -1 }],
  D: [{ t: "move", x: 1 }],
  "W+S": [{ t: "crouch", down: true }, { t: "jump", down: true }],
};

const apply = (world: World, event: Event) => {
  const w = world.wizard;
  if (event === "ownGone") {
    // A hole over the state's own surface (a grab takes it out).
    world.level.addHole(1, [{ x: 90, y: 1490, w: 320, h: 20 }, { x: 495, y: 1995, w: 110, h: 1010 }]);
  } else if (event === "otherGone") world.level.addHole(2, [{ x: 1495, y: 2495, w: 110, h: 510 }]);
  else if (event === "reflow") reanchor(world, buildLevel(INPUT));
  else if (event === "reflowLost") reanchor(world, buildLevel(LOST));
  else if (event === "moved") {
    detach(w);
    Object.assign(w, { x: 1000, y: 500, vx: 0, vy: 0 });
  }
};

type Expect = { contact: Contact["kind"]; jumped?: boolean; coyote?: boolean; ledgeLock?: boolean; wallLock?: boolean; throughLine?: boolean; jumpBuffered?: boolean };

/** The transition table (ADR-025, decision 4), as one step's result. */
const expected = (state: State, input: Input, event: Event): Expect | null => {
  if (state === "air" && (event === "ownGone" || event === "reflowLost")) return null; // air has no surface of its own
  const W = input === "W" || input === "W+S";
  // Moved by hand, or a reflow that loses the surface: air, every contact and lock cleared.
  if (event === "moved" || event === "reflowLost") return { contact: "air", jumped: false, coyote: false, wallLock: false, ledgeLock: false, jumpBuffered: W };
  if (event === "ownGone") {
    // Only that contact clears: the ground with coyote time, a wall or a ledge without.
    if (state === "groundLine" || state === "groundSolid") {
      if (W) return { contact: "air", jumped: true }; // W beats S; the ground was still there as the step began
      if (input === "S" && state === "groundLine") return { contact: "air", throughLine: true, coyote: false };
      return { contact: "air", coyote: true, jumped: false };
    }
    return { contact: "air", coyote: false, jumped: false, jumpBuffered: W };
  }
  // No event, another surface gone, or a reflow that keeps it: the table's rows.
  switch (state) {
    case "groundLine":
      if (W) return { contact: "air", jumped: true, throughLine: false }; // on the ground W beats S
      if (input === "S") return { contact: "air", throughLine: true, jumped: false };
      return { contact: "ground", jumped: false };
    case "groundSolid":
      if (W) return { contact: "air", jumped: true };
      return { contact: "ground", jumped: false }; // S: solids hold
    case "wall":
      if (W) return { contact: "air", jumped: true, wallLock: true };
      if (input === "A") return { contact: "air", jumped: false }; // stopped pressing toward it
      return { contact: "wall", jumped: false };
    case "ledge":
      if (input === "S" || input === "W+S") return { contact: "air", jumped: false, ledgeLock: true, jumpBuffered: false }; // S beats W
      if (W) return { contact: "ground" };
      return { contact: "ledge" }; // A or D, either way: nothing
    case "air":
      if (W) return { contact: "air", jumped: false, jumpBuffered: true }; // no air jump left: buffered
      return { contact: "air", jumped: false };
  }
};

const STATES: State[] = ["groundLine", "groundSolid", "wall", "ledge", "air"];
const INPUTS: Input[] = ["none", "W", "S", "A", "D", "W+S"];
const EVENTS: Event[] = ["none", "ownGone", "otherGone", "reflow", "reflowLost", "moved"];
const HANDS: Hands[] = ["empty", "carrying"];

const cases = STATES.flatMap((s) => HANDS.flatMap((h) => INPUTS.flatMap((i) => EVENTS.map((e) => [s, h, i, e] as const)))).filter(([s, , i, e]) => expected(s, i, e) !== null);

describe("pairwise: state × hands × input × surface event (ADR-025, decision 4)", () => {
  it("covers every row", () => expect(cases.length).toBe(5 * 2 * 6 * 6 - 2 * 2 * 6));

  it.each(cases)("%s, hands %s, %s, %s", (state, hands, input, event) => {
    const world = enter(state, hands);
    const w = world.wizard;
    if (state === "wall") world.held.x = 1; // still holding toward it
    apply(world, event);
    const events: StepEvent[] = step(world, COMMANDS[input], FIXED_DT);
    const want = expected(state, input, event)!;
    expect(w.contact.kind).toBe(want.contact);
    expect([w.posture, w.locomotion, w.hands]).toEqual(["stand", "walk", hands]); // B4 brings the rest; hands are the caller's
    if (want.jumped !== undefined) expect(events.some((e) => e.t === "jumped")).toBe(want.jumped);
    if (want.coyote !== undefined) expect(w.coyote > 0).toBe(want.coyote);
    if (want.ledgeLock !== undefined) expect(w.ledgeLock > 0).toBe(want.ledgeLock);
    if (want.wallLock !== undefined) expect(w.wallLock > 0).toBe(want.wallLock);
    if (want.throughLine !== undefined) expect(w.y + w.h > LINE.y).toBe(want.throughLine); // dropped through the line (or not)
    if (want.jumpBuffered !== undefined) expect(w.jumpBuffer > 0).toBe(want.jumpBuffered);
  });
});

describe("memory beside the dimensions", () => {
  it("a coyote-time wall jump kicks away from the last wall touched, on either side, though the contact is air by then", () => {
    for (const side of [-1, 1] as const) {
      // A wall on his left (its right side at 500) or on his right (its left side at 500).
      const solid = side === -1 ? { x: 400, y: 0, w: 100, h: 3000, blockId: 0 } : { x: 500, y: 0, w: 100, h: 3000, blockId: 0 };
      const world = createWorld(buildLevel({ ...INPUT, platforms: [], solids: [solid] }), TUNING, { x: side === -1 ? 500 : 482, y: 1000 });
      step(world, [{ t: "move", x: side }], FIXED_DT);
      until(world, () => world.wizard.contact.kind === "wall", 1);
      step(world, [{ t: "move", x: 0 }], FIXED_DT); // lets go: air, wallCoyote running
      expect(world.wizard.contact.kind).toBe("air");
      expect(world.wizard.wallCoyote).toBeGreaterThan(0);
      step(world, [{ t: "jump", down: true }], FIXED_DT);
      expect(Math.sign(world.wizard.vx)).toBe(-side);
    }
  });
});
