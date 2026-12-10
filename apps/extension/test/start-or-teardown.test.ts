import { describe, expect, it, vi } from "vitest";
import { startOrTeardown } from "../lib/game";

describe("startOrTeardown: a crash during start-up always tears down (Section 1.2)", () => {
  it("returns the start result and leaves everything in place", () => {
    const teardown = vi.fn();
    expect(startOrTeardown(() => "started", teardown)).toBe("started");
    expect(teardown).not.toHaveBeenCalled();
  });

  it("tears down and rethrows the original crash", () => {
    const crash = new TypeError("spawn failed");
    const teardown = vi.fn();
    expect(() => startOrTeardown(() => { throw crash; }, teardown)).toThrow(crash);
    expect(teardown).toHaveBeenCalledOnce();
    expect(teardown).toHaveBeenCalledWith(crash); // for the crash report (M1 PR I)
  });

  it("keeps the original crash first when teardown also fails", () => {
    const crash = new TypeError("spawn failed");
    const cleanup = new Error("host already detached");
    let thrown: unknown;
    try {
      startOrTeardown(() => { throw crash; }, () => { throw cleanup; });
    } catch (e) {
      thrown = e;
    }
    expect(thrown).toBeInstanceOf(AggregateError);
    expect((thrown as AggregateError).errors).toEqual([crash, cleanup]);
  });
});
