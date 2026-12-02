// Zod schema for telemetry samples. The metric list itself is in ../metrics.ts.
// A sample is a metric name and one bounded number: no strings, no extra fields,
// so the pipe can't carry URLs, titles, page IDs or text.

import { FRAME_MS_BUCKETS, MAX_COUNT, MAX_SESSION_S, METRIC_NAMES } from "../metrics.js";
import { z } from "./zod.js";

export const MetricNameSchema = z.enum(METRIC_NAMES);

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
