// ADR-025, decision 4 (B4): the pairwise walk for posture and locomotion. The states
// B4 adds (crouched, sprinting, sliding, a sprint in the air) × the inputs that touch
// them × the surface events; each checks contact, posture, locomotion and height.
// The contact-only states are in pairwise.test.ts.
import { describe, expect, it } from "vitest";
import { FIXED_DT, buildLevel, createWorld, detach, heightOf, reanchor, step, type Command, type Contact, type Locomotion, type LevelInput, type Posture, type World } from "../src/index.js";
import { TUNING, until } from "./support/movement.js";

/** A long line at y 1500 (his own surface) and a solid far away (another's). */
const LINE = { x0: 0, x1: 1500, y: 1500, blockId: 2, charStart: 0, charEnd: 150, kind: "line" as const };
const OTHER = { x: 1700, y: 2500, w: 100, h: 500, blockId: 1, source: 2 };
const INPUT: LevelInput = { platforms: [LINE], solids: [OTHER], width: 2000, height: 3000, contentEmPx: 14 };
const LOST: LevelInput = { ...INPUT, platforms: [] };

type State = "crouch" | "sprint" | "slide" | "airSprint";
type Input = "none" | "W" | "S" | "C" | "Cup" | "Shift" | "ShiftUp";
type Event = "none" | "ownGone" | "otherGone" | "reflow" | "reflowLost" | "moved";

const COMMANDS: Record<Input, Command[]> = {
  none: [],
  W: [{ t: "jump", down: true }],
  S: [{ t: "crouch", down: true }],
  C: [{ t: "low", down: true }],
  Cup: [{ t: "low", down: false }],
  Shift: [{ t: "sprint", down: true }],
  ShiftUp: [{ t: "sprint", down: false }],
};

/** Each state built for real, by its keys. */
const enter = (state: State): World => {
  const world = createWorld(buildLevel(INPUT), TUNING, { x: 100, y: 1500 - 44 });
  until(world, () => world.wizard.contact.kind === "ground", 1);
  const w = world.wizard;
  const steps = (commands: Command[], n = 1) => {
    for (let i = 0; i < n; i++) step(world, i === 0 ? commands : [], FIXED_DT);
  };
  if (state === "crouch") steps([{ t: "low", down: true }]);
  else {
    steps([{ t: "sprint", down: true }, { t: "move", x: 1 }], 20); // full sprint speed
    steps([{ t: "move", x: 0 }]);
    if (state === "slide") steps([{ t: "low", down: true }]);
    if (state === "airSprint") steps([{ t: "jump", down: true }]);
  }
  const want: Record<State, [Contact["kind"], Posture, Locomotion]> = {
    crouch: ["ground", "crouch", "walk"],
    sprint: ["ground", "stand", "sprint"],
    slide: ["ground", "crouch", "slide"],
    airSprint: ["air", "stand", "sprint"],
  };
  expect([w.contact.kind, w.posture, w.locomotion]).toEqual(want[state]);
  return world;
};

const apply = (world: World, event: Event) => {
  const w = world.wizard;
  if (event === "ownGone") world.level.addHole(1, [{ x: -10, y: 1490, w: 1520, h: 20 }]);
  else if (event === "otherGone") world.level.addHole(2, [{ x: 1695, y: 2495, w: 110, h: 510 }]);
  else if (event === "reflow") reanchor(world, buildLevel(INPUT));
  else if (event === "reflowLost") reanchor(world, buildLevel(LOST));
  else if (event === "moved") {
    detach(w);
    Object.assign(w, { x: 1000, y: 500, vx: 0, vy: 0 });
  }
};

type Expect = [Contact["kind"], Posture, Locomotion];

/** The transition rows for posture and locomotion (ADR-025, decision 4). */
const expected = (state: State, input: Input, event: Event): Expect | null => {
  if (state === "airSprint" && (event === "ownGone" || event === "reflowLost")) return null; // air has no surface of its own
  // Moved by hand, or a reflow that loses the surface: air, standing, walking (every contact and lock cleared).
  if (event === "moved" || event === "reflowLost") return ["air", "stand", "walk"];
  const lost = event === "ownGone"; // his line went: he falls, standing; a sprint is kept, a slide ends
  switch (state) {
    case "crouch":
      if (input === "W" || input === "S" || lost) return ["air", "stand", "walk"];
      if (input === "Cup") return ["ground", "stand", "walk"]; // room to stand
      return ["ground", "crouch", "walk"]; // Shift doesn't sprint crouched; C again changes nothing
    case "sprint":
      if (input === "C") return lost ? ["air", "stand", "walk"] : ["ground", "crouch", "slide"]; // C from a sprint slides
      if (input === "ShiftUp") return [lost ? "air" : "ground", "stand", "walk"];
      if (input === "W" || input === "S" || lost) return ["air", "stand", "sprint"]; // a sprint carries into the air
      return ["ground", "stand", "sprint"];
    case "slide":
      if (input === "W") return ["air", "stand", "sprint"]; // a jump out of a slide keeps the speed
      if (input === "S" || lost) return ["air", "stand", "walk"];
      return ["ground", "crouch", "slide"]; // releasing C or Shift doesn't end a slide early
    case "airSprint":
      return ["air", "stand", "sprint"]; // the air keeps a sprinting jump's sprint, whatever is pressed
  }
};

const STATES: State[] = ["crouch", "sprint", "slide", "airSprint"];
const INPUTS: Input[] = ["none", "W", "S", "C", "Cup", "Shift", "ShiftUp"];
const EVENTS: Event[] = ["none", "ownGone", "otherGone", "reflow", "reflowLost", "moved"];
const cases = STATES.flatMap((s) => INPUTS.flatMap((i) => EVENTS.map((e) => [s, i, e] as const))).filter(([s, i, e]) => expected(s, i, e) !== null);

describe("pairwise B4: posture × locomotion × input × surface event (ADR-025, decision 4)", () => {
  it("covers every row", () => expect(cases.length).toBe(4 * 7 * 6 - 2 * 7));

  it.each(cases)("%s, %s, %s", (state, input, event) => {
    const world = enter(state);
    apply(world, event);
    step(world, COMMANDS[input], FIXED_DT);
    const w = world.wizard;
    expect([w.contact.kind, w.posture, w.locomotion]).toEqual(expected(state, input, event));
    expect(w.h).toBe(heightOf(w.posture, TUNING)); // the box matches the posture
  });
});
