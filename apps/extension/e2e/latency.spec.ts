// CI gate "latency" (ADR-011; extension doc, Section 11.1): the whole suite runs
// twice, and the second run's build must really carry the 250 ms delay: the build
// reports it, and a real grab's round trip through the local room authority takes
// at least that long, with nothing lifted before it's granted.
import type { GhostRun, RoomObject } from "@webwiz/protocol";
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame, workerState } from "./fixtures";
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


// A deterministic barrier AFTER the real authority grants, BEFORE props publishes.
// Both latency builds exercise the same ordering without guessing a timeout.
async function pendingHeading(page: Page, sw: Worker): Promise<string> {
  await gameCall(sw, TOASTER, "setCombat", { bugMax: 0, spiderMax: 0 });
  await gameCall(sw, TOASTER, "holdGrabReply");
  const obj = await gameCall<string | null>(sw, TOASTER, "grabAt", await headingPoint(page));
  if (!obj) throw new Error("heading grab did not start");
  await expect.poll(() => gameCall<boolean>(sw, TOASTER, "grabReplyHeld")).toBe(true);
  expect((await status(sw)).props.props).toContainEqual(expect.objectContaining({ obj, phase: "reaching", ownership: 0, at: null }));
  expect((await status(sw)).props.holes.open).toBe(0);
  expect(await gameCall<RoomObject[]>(sw, TOASTER, "roomSnapshot")).toContainEqual(expect.objectContaining({ obj, state: "held", ownership: 1 }));
  expect((await workerState(sw)).held).toBeNull();
  return obj;
}

const ghostGrabs = async (sw: Worker, obj: string) =>
  (await gameCall<GhostRun | null>(sw, TOASTER, "ghostRun"))?.events.filter(e => e.kind === "grab" && e.grab.obj === obj) ?? [];

test("an identical replacement during a granted grab is not the original source", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await playing(page, sw);
  const obj = await pendingHeading(page, sw);
  expect(await ghostGrabs(sw, obj)).toEqual([]);
  const beforeRescan = (await status(sw)).rescans;
  await page.evaluate(() => {
    const h = document.querySelector(".mw-parser-output h2")!;
    // Same markup and text, new descendant identities.
    h.replaceChildren(...[...h.childNodes].map(node => node.cloneNode(true)));
  });
  await expect.poll(async () => (await status(sw)).rescans.requested.content ?? 0).toBeGreaterThan(beforeRescan.requested.content ?? 0);
  await gameCall(sw, TOASTER, "releaseGrabReply");
  await expect.poll(() => gameCall<RoomObject[]>(sw, TOASTER, "roomSnapshot")).toEqual([]);
  expect((await status(sw)).props.props).toHaveLength(0);
  expect((await status(sw)).props.holes.open).toBe(0);
  expect(await ghostGrabs(sw, obj)).toEqual([]);
  expect((await workerState(sw)).held).toBeNull();
  await expect.poll(async () => (await status(sw)).rescans.restarts, { timeout: 15_000 }).toBeGreaterThan(beforeRescan.restarts);
  await expect.poll(async () => (await status(sw)).scan.complete, { timeout: 15_000 }).toBe(true);
  const retry = await pendingHeading(page, sw);
  expect(retry).not.toBe(obj);
  await gameCall(sw, TOASTER, "releaseGrabReply");
  await expect.poll(async () => (await status(sw)).props.props.find(p => p.obj === retry)?.phase).toBe("carried");
  expect((await status(sw)).props.holes.open).toBe(1);
});

test("a layout-only change during a granted grab still lifts the exact source", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await playing(page, sw);
  const obj = await pendingHeading(page, sw);
  const widths = await page.evaluate(() => {
    const h = document.querySelector<HTMLElement>(".mw-parser-output h2")!;
    const r = document.createRange();
    r.selectNodeContents(h);
    const before = r.getBoundingClientRect().width;
    h.style.fontSize = "40px";
    return [before, r.getBoundingClientRect().width];
  });
  expect(widths[1]).not.toBe(widths[0]);
  await gameCall(sw, TOASTER, "releaseGrabReply");
  await expect.poll(async () => (await status(sw)).props.props.find(p => p.obj === obj)?.phase).toBe("carried");
  expect((await status(sw)).props.holes.open).toBe(1);
  await expect.poll(async () => (await workerState(sw)).held?.snapshot.kind).toBe("heading");
  await expect.poll(async () => (await ghostGrabs(sw, obj)).length).toBe(1);
});

test("dismissing with an approved but unpublished grab leaves no page or Store residue", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = await serialize(page);
  const looks = await pageLooks(page);
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");
  await pendingHeading(page, sw);
  await toggleGame(sw, TOASTER); // teardown releases the held reply
  await expect.poll(() => gameStatus(sw, TOASTER)).toBeNull();
  await expect.poll(() => serialize(page)).toBe(before);
  await expect.poll(() => pageLooks(page)).toBe(looks);
  await expect.poll(async () => (await workerState(sw)).activeGame).toBeNull();
  expect((await workerState(sw)).held).toBeNull();
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");
  expect((await status(sw)).props.props).toHaveLength(0);
  expect((await workerState(sw)).held).toBeNull();
});
