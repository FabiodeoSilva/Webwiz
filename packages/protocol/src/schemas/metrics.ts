// Zod schema for telemetry samples. The metric list itself is in ../metrics.ts.
// A sample is a metric name and one bounded number: no strings, no extra fields,
// so the pipe can't carry URLs, titles, page IDs or text.

import { FRAME_MS_BUCKETS, MAX_BATCH_CRASHES, MAX_BATCH_SAMPLES, MAX_COUNT, MAX_SESSION_S, METRICS_VERSION, METRIC_NAMES } from "../metrics.js";
import { ScrubbedReportSchema } from "./crash.js";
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

const samples = z.array(MetricSampleSchema).max(MAX_BATCH_SAMPLES);
const crashes = z.array(ScrubbedReportSchema).max(MAX_BATCH_CRASHES);

/**
 * The `telemetryBuffer` record in local storage (Section 7.1): samples and scrubbed
 * reports waiting to be sent, kept only with consent. `added` counts samples since
 * the last batch (a batch goes every 50). `rev` rises on every write (Section 7.2).
 */
export const TelemetryBufferRecordSchema = z.strictObject({
  rev: z.int().min(0).max(Number.MAX_SAFE_INTEGER),
  samples,
  crashes,
  added: z.int().min(0).max(MAX_BATCH_SAMPLES * 2),
});
export type TelemetryBufferRecord = z.infer<typeof TelemetryBufferRecordSchema>;

/** What the worker POSTs to the telemetry endpoint: the metric list's version, samples and reports, nothing else. */
export const TelemetryBatchSchema = z.strictObject({ v: z.literal(METRICS_VERSION), samples, crashes });
export type TelemetryBatch = z.infer<typeof TelemetryBatchSchema>;
