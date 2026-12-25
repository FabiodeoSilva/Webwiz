import { describe, expect, it } from "vitest";
import { minimize, requireInvariant, verifyReplay } from "../../../../tools/fuzz/campaign.js";

describe("fuzzer infrastructure positive controls", () => {
  it("deletes noise while preserving a specific counterexample", async () => {
    const result = await minimize([0, 1, 2, 3, 4, 5], async xs => xs.includes(1) && xs.includes(4));
    expect(result).toEqual([1, 4]);
  });
  it("detects a planted non-deterministic trace", async () => {
    let count = 0;
    await expect(verifyReplay(() => ++count, 1, [])).rejects.toThrow("different traces");
  });
  it("exposes invariant identifiers on failure", () => {
    expect(() => requireInvariant(false, "2a", "planted violation")).toThrow("planted violation");
  });
});
