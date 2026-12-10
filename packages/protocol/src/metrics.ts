// The closed telemetry metric list (ADR-009, extension doc Section 8; ratified as
// metric list v1, 2026-12-01). Adding a metric is a protocol change on purpose:
// bump METRICS_VERSION and update the privacy disclosures in the same PR
// (ADR-014). The Zod schema for samples is in schemas/metrics.ts; the guard in guards.ts.

export const METRICS_VERSION = 1;

export const METRIC_NAMES = ["session_length_s", "summons", "items_carried", "frame_ms_bucket"] as const;
export type MetricName = (typeof METRIC_NAMES)[number];

/** Frame-time histogram buckets in ms: each is an upper bound; 1000 holds everything over 250. */
export const FRAME_MS_BUCKETS = [8, 16, 33, 50, 100, 250, 1000] as const;
export type FrameMsBucket = (typeof FRAME_MS_BUCKETS)[number];

export const MAX_SESSION_S = 86_400; // one day
export const MAX_COUNT = 0xffff;

/** The bucket for a frame time: the smallest bound at or above it; 1000 for anything over 250 or not a number. */
export const frameMsBucket = (ms: number): FrameMsBucket => {
  for (const bound of FRAME_MS_BUCKETS) if (ms <= bound) return bound;
  return 1000;
};

/** The most samples a batch (and the worker's buffer) holds; more wait for the next one, or are dropped when it's full. */
export const MAX_BATCH_SAMPLES = 512;
/** The most crash reports a batch (and the buffer) holds. */
export const MAX_BATCH_CRASHES = 4;
