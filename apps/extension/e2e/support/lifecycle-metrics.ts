// Browser counters are renderer-wide, not game-attributed. Compare identical
// warmed, quiescent test fixtures, not raw heap during active play.
export type ResourceSample = Readonly<{
  documents: number;
  nodes: number;
  listeners: number;
  heapBytes: number;
}>;

/** A deterministic structural regression, not a guessed heap-byte budget. */
export const retainedResourceErrors = (baseline: ResourceSample, sample: ResourceSample): string[] =>
  (["documents", "nodes", "listeners"] as const).flatMap((key) =>
    sample[key] > baseline[key] ? [`${key}: +${sample[key] - baseline[key]} after teardown`] : [],
  );

export const summarizeLifecycle = (samples: readonly ResourceSample[]) => {
  if (samples.length < 2) throw new Error("need a baseline and a later sample");
  const start = samples[0]!, end = samples.at(-1)!;
  // Diagnostic only: retained JS heap varies with GC, cached code, and browser
  // internals. No uncalibrated memory threshold or synthetic performance claim.
  const delta = { documents: end.documents - start.documents, nodes: end.nodes - start.nodes, listeners: end.listeners - start.listeners, heapBytes: end.heapBytes - start.heapBytes };
  return { delta, samples };
};

export const frameWindow = (intervals: readonly number[]) => {
  if (intervals.length === 0 || intervals.some((x) => !Number.isFinite(x) || x <= 0)) throw new Error("invalid frame intervals");
  const sorted = [...intervals].sort((a, b) => a - b);
  const elapsed = intervals.reduce((sum, x) => sum + x, 0);
  return {
    frames: intervals.length,
    elapsedMs: elapsed,
    fps: intervals.length * 1000 / elapsed,
    p95Ms: sorted[Math.ceil(sorted.length * 0.95) - 1]!,
    maxGapMs: sorted.at(-1)!,
  };
};
