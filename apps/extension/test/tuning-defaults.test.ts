// The tuning the game ships with, where a track-B step turned a move on by default.
import { DEFAULT_JAY_MATTER, DEFAULT_PIECE_PHYSICS, DEFAULT_TUNING, MAX_SLOPE_DEG } from "@webwiz/content";
import { FIXED_DT, PX_PER_M } from "@webwiz/sim";
import { describe, expect, it } from "vitest";

describe("shipped tuning (M2 track B)", () => {
  it("has a double jump (B3: airJumps 1; ADR-025, decision 3)", () => expect(DEFAULT_TUNING.airJumps).toBe(1));
  // The architect's rulings on ADR-029's build (physics.md, "P2 A2, step 2").
  it("ordinary text holds at least twice his weight per step, so walking breaks nothing (T2's ruling)", () => {
    const weightPerStep = DEFAULT_JAY_MATTER.jayMassKg * (DEFAULT_TUNING.gravity / PX_PER_M) * FIXED_DT;
    expect(DEFAULT_PIECE_PHYSICS.loadCapacity).toBeGreaterThanOrEqual(2 * weightPerStep);
    expect(DEFAULT_PIECE_PHYSICS.loadBreakSteps).toBe(6);
  });
  it("has one support angle, 50°, for the controller and the contract", () => {
    expect(MAX_SLOPE_DEG).toBe(50);
    expect(DEFAULT_TUNING.maxSlopeDeg).toBe(MAX_SLOPE_DEG);
  });
});
