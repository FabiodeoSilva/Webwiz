// The closed telemetry metric list (ADR-009, extension doc Section 8).
// Adding a metric is a protocol change on purpose: bump METRICS_VERSION and
// update the privacy disclosures in the same PR (ADR-014).
// A sample is a metric name and one bounded number: no strings, no extra
// fields, so the pipe can't carry URLs, titles, page IDs or text.

import { z } from "./zod.js";

export const METRICS_VERSION = 1;

export const METRIC_NAMES = ["session_length_s", "summons", "items_carried", "frame_ms_bucket"] as const;
export const MetricNameSchema = z.enum(METRIC_NAMES);
export type MetricName = z.infer<typeof MetricNameSchema>;

/** Frame-time histogram buckets in ms: each is an upper bound; 1000 holds everything over 250. */
export const FRAME_MS_BUCKETS = [8, 16, 33, 50, 100, 250, 1000] as const;
export type FrameMsBucket = (typeof FRAME_MS_BUCKETS)[number];

const MAX_SESSION_S = 86_400; // one day
const MAX_COUNT = 0xffff;

const count = z.int().min(0).max(MAX_COUNT);

export const MetricSampleSchema = z.discriminatedUnion("metric", [
  /** Length of one play session, in whole seconds. */
  z.strictObject({ metric: z.literal("session_length_s"), value: z.int().min(0).max(MAX_SESSION_S) }),
  /** Summons since the last batch. */
  z.strictObject({ metric: z.literal("summons"), value: count }),
  /** Items carried to another article since the last batch. */
  z.strictObject({ metric: z.literal("items_carried"), value: count }),
  /** One frame's duration, as its bucket (see frameMsBucket). */
  z.strictObject({
    metric: z.literal("frame_ms_bucket"),
    value: z.union(FRAME_MS_BUCKETS.map((b) => z.literal(b))),
  }),
]);
export type MetricSample = z.infer<typeof MetricSampleSchema>;

/** The bucket for a frame time: the smallest bound at or above it; 1000 for anything over 250 or not a number. */
export const frameMsBucket = (ms: number): FrameMsBucket => {
  for (const bound of FRAME_MS_BUCKETS) if (ms <= bound) return bound;
  return 1000;
};
