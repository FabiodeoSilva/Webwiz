// CI gate "latency" (ADR-011; extension doc, Section 11.1): the whole suite runs
// twice, and the second run's build must really carry the 250 ms delay: the build
// reports it, and a real grab's round trip through the local room authority takes
// at least that long, with nothing lifted before it's granted.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";
import { headingPoint } from "./support/grab";

const TOASTER = articleUrl("Toaster");
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

const playing = async (page: Page, sw: Worker) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");
};

test("the build under test injects the expected latency", async ({ serviceWorker, expectedLatencyMs }) => {
  const latencyMs = await serviceWorker.evaluate(
    () => (globalThis as unknown as { __webwizE2E: { latencyMs: number } }).__webwizE2E.latencyMs,
  );
  expect(latencyMs).toBe(expectedLatencyMs);
});

test("a grab is granted after the authority's round trip, and nothing is lifted before", async ({ context, serviceWorker, expectedLatencyMs }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await playing(page, serviceWorker);
  const point = await headingPoint(page);
  const obj = await gameCall<string | null>(serviceWorker, TOASTER, "grabAt", point);
  expect(obj).toMatch(/^l:p\d+$/); // local IDs carry the room prefix (answer 7)
  // Until granted: reaching, no ownership.
  const early = (await status(serviceWorker)).props;
  if (expectedLatencyMs > 0) {
    expect(early.props).toHaveLength(1);
    expect(early.props[0]).toMatchObject({ obj, phase: "reaching", ownership: 0, kind: "heading", at: null }); // no body yet
  }
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");
  const { grabs, props } = (await status(serviceWorker)).props;
  expect(props[0]).toMatchObject({ obj, ownership: 1 });
  const roundTrip = grabs[0]!.answeredAt! - grabs[0]!.requestedAt;
  console.log(`grab round trip at ${expectedLatencyMs} ms: ${roundTrip.toFixed(1)} ms`);
  expect(grabs[0]!.granted).toBe(true);
  expect(roundTrip).toBeGreaterThanOrEqual(expectedLatencyMs);
  if (expectedLatencyMs === 0) expect(roundTrip).toBeLessThan(50);
});
