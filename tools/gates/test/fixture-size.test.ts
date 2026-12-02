import { describe, expect, it } from "vitest";
import { FIXTURE_BUDGET_BYTES, fixtureSizeProblems } from "../fixture-size.ts";

describe("fixture size gate (ADR-018)", () => {
  it("passes within 30 MB and fails past it", () => {
    expect(fixtureSizeProblems(FIXTURE_BUDGET_BYTES)).toEqual([]);
    expect(fixtureSizeProblems(FIXTURE_BUDGET_BYTES + 1)).toHaveLength(1);
  });
});
