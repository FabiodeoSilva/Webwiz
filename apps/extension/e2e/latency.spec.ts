// CI gate "latency" (ADR-011; extension doc, Section 11.1): the whole suite runs
// twice, and the second run's build must really carry the 250 ms delay.
import { expect, test } from "./fixtures";

test("the build under test injects the expected latency", async ({ serviceWorker, expectedLatencyMs }) => {
  const latencyMs = await serviceWorker.evaluate(
    () => (globalThis as unknown as { __webwizE2E: { latencyMs: number } }).__webwizE2E.latencyMs,
  );
  expect(latencyMs).toBe(expectedLatencyMs);
});
