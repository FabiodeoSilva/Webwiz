import { describe, expect, it } from "vitest";
import { frameWindow, retainedResourceErrors, summarizeLifecycle, type ResourceSample } from "../e2e/support/lifecycle-metrics";

const baseline: ResourceSample = { documents: 1, nodes: 200, listeners: 8, heapBytes: 10000 };

describe("lifecycle measurement", () => {
  it("detects a single retained listener even if the node and heap counts fell", () => {
    expect(retainedResourceErrors(baseline, { ...baseline, nodes: 190, listeners: 9, heapBytes: 8000 })).toEqual(["listeners: +1 after teardown"]);
  });
  it("detects a detached DOM subtree and retained document", () => {
    expect(retainedResourceErrors(baseline, { ...baseline, documents: 2, nodes: 203 })).toEqual(["documents: +1 after teardown", "nodes: +3 after teardown"]);
  });
  it("does not invent a calibrated heap ceiling", () => {
    expect(retainedResourceErrors(baseline, { ...baseline, heapBytes: 20000 })).toEqual([]);
    expect(summarizeLifecycle([baseline, { ...baseline, heapBytes: 20000 }]).delta.heapBytes).toBe(10000);
  });
  it("detects a resource leak hidden by a later partial cleanup when each cycle is checked", () => {
    const samples = [baseline, { ...baseline, listeners: 10 }, baseline];
    expect(retainedResourceErrors(samples[0]!, samples[1]!)).toEqual(["listeners: +2 after teardown"]);
    expect(summarizeLifecycle(samples).delta.listeners).toBe(0);
  });
  it("measures FPS from elapsed frame intervals, not a mean of instantaneous FPS", () => {
    expect(frameWindow([10, 30])).toEqual({ frames: 2, elapsedMs: 40, fps: 50, p95Ms: 30, maxGapMs: 30 });
  });
  it("retains the tail and max gap (a stutter can hide under mean FPS)", () => {
    expect(frameWindow([...Array(18).fill(16), 30, 200])).toEqual({
      frames: 20, elapsedMs: 518, fps: 20000 / 518, p95Ms: 30, maxGapMs: 200,
    });
  });
  it("rejects a missing or invalid sample rather than reporting 0 fps", () => {
    expect(() => frameWindow([])).toThrow("invalid frame intervals");
    expect(() => frameWindow([16, 0])).toThrow("invalid frame intervals");
    expect(() => summarizeLifecycle([baseline])).toThrow("need a baseline");
  });
});
