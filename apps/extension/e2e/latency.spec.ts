// CI gate "latency" (ADR-011; extension doc, Section 11.1): the whole suite runs
// twice, and the second run's build must really carry the 250 ms delay.
// Placeholder until skeleton slice 3: nothing in the game calls the authority yet,
// so this checks the build's setting only. Slice 3 adds a check that a real grab
// round trip takes at least 250 ms in that build.
import { expect, test } from "./fixtures";

test("the build under test injects the expected latency", async ({ serviceWorker, expectedLatencyMs }) => {
  const latencyMs = await serviceWorker.evaluate(
    () => (globalThis as unknown as { __webwizE2E: { latencyMs: number } }).__webwizE2E.latencyMs,
  );
  expect(latencyMs).toBe(expectedLatencyMs);
});
