// The tuning the game ships with, where a track-B step turned a move on by default.
import { DEFAULT_TUNING } from "@webwiz/content";
import { describe, expect, it } from "vitest";

describe("shipped tuning (M2 track B)", () => {
  it("has a double jump (B3: airJumps 1; ADR-025, decision 3)", () => expect(DEFAULT_TUNING.airJumps).toBe(1));
});
