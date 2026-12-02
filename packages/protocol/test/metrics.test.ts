import { describe, expect, it } from "vitest";
import {
  FRAME_MS_BUCKETS,
  METRIC_NAMES,
  METRICS_VERSION,
  frameMsBucket,
} from "../src/index.js";
import {
  MetricNameSchema,
  MetricSampleSchema,
} from "../src/schemas/index.js";

describe("closed metric list (ADR-009)", () => {
  it("holds exactly the four approved metrics, at version 1", () => {
    expect([...METRIC_NAMES]).toEqual(["session_length_s", "summons", "items_carried", "frame_ms_bucket"]);
    expect(METRICS_VERSION).toBe(1);
  });

  it("accepts listed names and rejects everything else", () => {
    for (const name of METRIC_NAMES) expect(MetricNameSchema.safeParse(name).success).toBe(true);
    for (const name of ["page_views", "", "SUMMONS", "summons ", "url"]) {
      expect(MetricNameSchema.safeParse(name).success).toBe(false);
    }
  });
});

describe("metric samples carry one number and nothing else", () => {
  it.each([
    ["session_length_s", 0],
    ["session_length_s", 86_400],
    ["summons", 1],
    ["items_carried", 65_535],
    ["frame_ms_bucket", 16],
    ["frame_ms_bucket", 1000],
  ])("accepts %s = %d", (metric, value) => {
    expect(MetricSampleSchema.safeParse({ metric, value }).success).toBe(true);
  });

  it.each([
    ["session_length_s", 86_401],
    ["session_length_s", -1],
    ["session_length_s", 1.5],
    ["summons", 65_536],
    ["items_carried", Number.NaN],
    ["frame_ms_bucket", 17],
    ["frame_ms_bucket", 0],
  ])("rejects %s = %d", (metric, value) => {
    expect(MetricSampleSchema.safeParse({ metric, value }).success).toBe(false);
  });

  it("rejects text values and extra fields, so no page data can ride along", () => {
    expect(MetricSampleSchema.safeParse({ metric: "summons", value: "1" }).success).toBe(false);
    expect(MetricSampleSchema.safeParse({ metric: "summons", value: 1, page: "Toaster" }).success).toBe(false);
    expect(MetricSampleSchema.safeParse({ metric: "summons", value: 1, pageId: 12345 }).success).toBe(false);
    expect(MetricSampleSchema.safeParse({ metric: "page_title", value: 1 }).success).toBe(false);
  });
});

describe("frameMsBucket", () => {
  it("rounds a frame time up to its bucket", () => {
    expect(frameMsBucket(0)).toBe(8);
    expect(frameMsBucket(8)).toBe(8);
    expect(frameMsBucket(8.01)).toBe(16);
    expect(frameMsBucket(16.7)).toBe(33);
    expect(frameMsBucket(250)).toBe(250);
  });

  it("puts everything over 250 ms, and nonsense, in the last bucket", () => {
    expect(frameMsBucket(251)).toBe(1000);
    expect(frameMsBucket(5000)).toBe(1000);
    expect(frameMsBucket(Number.NaN)).toBe(1000);
  });

  it("only ever returns a listed bucket", () => {
    for (const ms of [-5, 0, 3, 20, 40, 75, 120, 999]) expect(FRAME_MS_BUCKETS).toContain(frameMsBucket(ms));
  });
});
