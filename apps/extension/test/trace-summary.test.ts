import { describe, expect, it } from "vitest";
import { CONTROL_END, CONTROL_START, createTraceSummary, PLAY_MARK, TRACE_CANDIDATE_CAP, type TraceEvent } from "../e2e/support/trace-summary";

const url = "chrome-extension://test-id/game.js";
const layout = (ts: number, script = url): TraceEvent => ({ name: "Layout", ts, args: { beginData: { stackTrace: [{ url: script, functionName: "measure" }] } } });
const marks = [{ name: CONTROL_START, ts: 100 }, { name: CONTROL_END, ts: 200 }, { name: PLAY_MARK, ts: 300 }];

describe("streamed frame trace attribution", () => {
  it("handles out-of-order chunks and counts only the game after the play marker", () => {
    const trace = createTraceSummary(url);
    trace.ingest([layout(301), layout(150), layout(299), layout(399, "https://example.org/game.js"), { name: "MinorGC" }]);
    trace.ingest(marks);
    trace.ingest([layout(300, url + "?v=2"), layout(90), { name: "MajorGC" }]);
    expect(trace.result()).toMatchObject({ markerOrder: true, planted: 1, forced: 2, minor: 1, major: 1, invalid: 0, overflow: 0, retained: 5 });
    expect(trace.result().samples.map(x => x.ts)).toEqual([301, 300]);
  });
  it("finds attribution below the first eight frames and accepts the alternate trace stack field", () => {
    const t = createTraceSummary(url);
    t.ingest(marks);
    t.ingest([layout(150), { name: "Layout", ts: 400, args: { data: { stackTrace: [...Array.from({ length: 12 }, () => ({ url: "https://page.org/code.js" })), { url }] } } }]);
    expect(t.result()).toMatchObject({ planted: 1, forced: 1 });
    expect(t.result().samples[0]?.stack).toHaveLength(8);
  });
  it("reports missing or misordered markers and missing planted attribution rather than a valid zero", () => {
    for (const list of [[], [marks[0]!, marks[2]!], [marks[0]!, { name: CONTROL_END, ts: 99 }, marks[2]!]]) {
      const t = createTraceSummary(url); t.ingest(list);
      expect(t.result().markerOrder).toBe(false);
    }
    const t = createTraceSummary(url); t.ingest(marks); t.ingest([layout(150, "https://page.org/game.js")]);
    expect(t.result()).toMatchObject({ markerOrder: true, planted: 0, forced: 0 });
  });
  it("flags malformed attributed timestamps and bounds pathological candidate retention", () => {
    const t = createTraceSummary(url); t.ingest(marks);
    t.ingest([{ name: "Layout", args: { beginData: { stackTrace: [{ url }] } } }]);
    for (let i = 0; i < TRACE_CANDIDATE_CAP + 10; i++) t.ingest([layout(310 + i)]);
    expect(t.result()).toMatchObject({ invalid: 1, overflow: 10, retained: TRACE_CANDIDATE_CAP, forced: TRACE_CANDIDATE_CAP });
  });
  it("does not retain any of 100,000 unrelated timeline events", () => {
    const t = createTraceSummary(url);
    for (let i = 0; i < 100_000; i++) t.ingest([{ name: "FunctionCall", ts: i }]);
    t.ingest(marks); t.ingest([layout(150), layout(400, "https://page.org/game.js")]);
    expect(t.result()).toMatchObject({ retained: 1, planted: 1, forced: 0, overflow: 0 });
  });
});
