// Restore/zero-idle follow-up. Same document, several real game instances,
// multiple teardown paths, an independent Chromium resource census and a long
// destruction workload in the existing isolated nightly timing lane.
import type { CDPSession, Page, Worker } from "@playwright/test";
import { DEFAULT_PIECE_PHYSICS, DEFAULT_PROP_PHYSICS } from "@webwiz/content";
import { TOAST_MS } from "../lib/timings";
import { articleUrl, expect, gameCall, gameStatus, htmlChildren, pageLooks, pressMenu, serialize, test, toggleGame, WIZARD, workerState } from "./fixtures";
import { headingPoint } from "./support/grab";
import { frameWindow, retainedResourceErrors, summarizeLifecycle, type ResourceSample } from "./support/lifecycle-metrics";

const KETTLE = articleUrl("Clockwork_kettle");
const TOASTER = articleUrl("Toaster");

const quietFrame = (page: Page) => page.evaluate(() => new Promise<void>((resolve) =>
  requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
));

/** No GC or tracing during the FPS sample. GC is only requested at quiescent boundaries. */
const resources = async (cdp: CDPSession, collect: boolean): Promise<ResourceSample> => {
  if (collect) {
    await cdp.send("HeapProfiler.collectGarbage");
    await cdp.send("HeapProfiler.collectGarbage");
  }
  const { documents, nodes, jsEventListeners } = await cdp.send("Memory.getDOMCounters");
  const heap = await cdp.send("Runtime.getHeapUsage");
  return { documents, nodes, listeners: jsEventListeners, heapBytes: heap.usedSize };
};

const idle = async (page: Page, sw: Worker, url: string, before: { dom: string; looks: string }) => {
  await expect.poll(() => gameStatus(sw, url)).toBeNull();
  await expect.poll(() => workerState(sw)).toMatchObject({ activeGame: null, registered: [], held: null });
  await expect.poll(() => htmlChildren(page), { timeout: TOAST_MS + 3000 }).toBe(2);
  await quietFrame(page);
  expect(await serialize(page)).toBe(before.dom);
  expect(await pageLooks(page)).toBe(before.looks);
  expect(await page.evaluate(() => [...CSS.highlights.keys()].filter((n) => n.startsWith("ww-")))).toEqual([]);
};

const summon = async (sw: Worker, url: string) => {
  await toggleGame(sw, url);
  await expect.poll(async () => (await gameStatus(sw, url))?.playing, { timeout: 15_000 }).toBe(true);
};

const grabDrop = async (page: Page, sw: Worker, url: string) => {
  const obj = await gameCall<string | null>(sw, url, "grabAt", await headingPoint(page));
  expect(obj).not.toBeNull();
  await expect.poll(async () => (await gameStatus(sw, url))?.props.props.find((p) => p.obj === obj)?.phase).toBe("carried");
  expect((await gameStatus(sw, url))!.props.holes.open).toBeGreaterThan(0);
  // Clear of the lead picture: at his spawn, the heading in his hand is inside it, and a release
  // inside a wall is refused (ADR-031, triage ruling 3).
  await gameCall(sw, url, "placeWizard", { x: 250, y: 200 });
  await expect.poll(async () => (await gameStatus(sw, url))!.wizard.onGround).toBe(true);
  await gameCall(sw, url, "dropCarried");
  await expect.poll(async () => {
    const p = (await gameStatus(sw, url))?.props.props.find((p) => p.obj === obj);
    return p !== undefined && ["flying", "settling", "resting"].includes(p.phase);
  }).toBe(true);
  await expect.poll(async () => (await workerState(sw)).held).toBeNull();
};

type Exit = "toolbar" | "menu" | "fault";

/** Exercise normal host input after the game exits, not merely absence of layers. */
const installHostProbe = (page: Page) => page.evaluate(() => {
  const button = document.createElement("button");
  button.id = "lifecycle-host-probe";
  button.textContent = "Site button";
  const host = { clicks: 0, keys: 0, prevented: false };
  button.addEventListener("click", () => host.clicks++);
  button.addEventListener("keydown", (event) => {
    if (event.code === "KeyA") { host.keys++; host.prevented ||= event.defaultPrevented; }
  });
  document.body.append(button);
  (globalThis as unknown as { lifecycleHost: typeof host }).lifecycleHost = host;
});
const hostResponds = async (page: Page, count: number) => {
  await page.locator("#lifecycle-host-probe").click();
  await page.keyboard.press("KeyA");
  expect(await page.evaluate(() => (globalThis as unknown as {
    lifecycleHost: { clicks: number; keys: number; prevented: boolean };
  }).lifecycleHost)).toEqual({ clicks: count, keys: count, prevented: false });
};

test("same-page teardown releases warmed renderer resources after toolbar, menu and fault", async ({ context, serviceWorker: sw }, info) => {
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(KETTLE);
  await installHostProbe(page);
  const before = { dom: await serialize(page), looks: await pageLooks(page) };
  const cdp = await context.newCDPSession(page);
  const samples: ResourceSample[] = [];
  let cold: ResourceSample | null = null;
  const warm: ResourceSample[] = [];
  const active: ResourceSample[] = [];

  const cycle = async (exit: Exit, number: number) => {
    await page.evaluate(() => { (document.activeElement as HTMLElement | null)?.blur(); scrollTo(0, 0); });
    await summon(sw, KETTLE);
    expect(await htmlChildren(page)).toBe(4);
    await grabDrop(page, sw, KETTLE);
    active.push(await resources(cdp, false));
    if (exit === "toolbar") await toggleGame(sw, KETTLE);
    else if (exit === "menu") await pressMenu(page, "dismiss");
    else await gameCall(sw, KETTLE, "injectFault");
    await idle(page, sw, KETTLE, before);
    const messages = (await workerState(sw)).relayMessages;
    await hostResponds(page, number);
    // Stimulus for stale mutation/scroll/resize callbacks after dismissal.
    await page.evaluate(() => {
      const node = document.createElement("span");
      node.textContent = "temporary site update";
      document.body.append(node);
      node.remove();
      scrollTo(0, 0);
    });
    await page.setViewportSize({ width: 1260, height: 800 });
    await page.setViewportSize({ width: 1280, height: 800 });
    await idle(page, sw, KETTLE, before);
    expect((await workerState(sw)).relayMessages).toBe(messages);
    return resources(cdp, true);
  };

  try {
    await quietFrame(page);
    cold = await resources(cdp, true);
    // Plant and remove a *real* listener, proving the CDP counter can see one.
    await page.evaluate(() => {
      const handler = () => {};
      window.addEventListener("lifecycle-plant", handler);
      (globalThis as unknown as { lifecyclePlant?: () => void }).lifecyclePlant = handler;
    });
    const planted = await resources(cdp, false);
    expect(planted.listeners).toBeGreaterThan(cold.listeners);
    await page.evaluate(() => {
      const g = globalThis as unknown as { lifecyclePlant?: () => void };
      window.removeEventListener("lifecycle-plant", g.lifecyclePlant!);
      delete g.lifecyclePlant;
    });
    expect((await resources(cdp, true)).listeners).toBeLessThanOrEqual(cold.listeners);

    // Warm compilation/measurement and each teardown path before declaring the
    // steady-state baseline. Cold-to-warm growth is still recorded for review.
    for (const [i, exit] of (["toolbar", "menu", "fault"] as const).entries()) warm.push(await cycle(exit, i + 1));
    const baseline = warm.at(-1)!;
    samples.push(baseline);

    for (const [i, exit] of (["toolbar", "menu", "fault"] as const).entries()) {
      const sample = await cycle(exit, i + 4);
      samples.push(sample);
      expect(active.at(-1)!.listeners, "active game listener population must be visible").toBeGreaterThan(baseline.listeners);
      expect(retainedResourceErrors(baseline, sample), `retained resources after ${exit}`).toEqual([]);
    }
  } finally {
    await info.attach("lifecycle-resources.json", { body: JSON.stringify({ cold, warm, active, samples, summary: samples.length > 1 ? summarizeLifecycle(samples) : null }), contentType: "application/json" });
    await cdp.detach();
  }
});

const fps = async (page: Page) => frameWindow(await page.evaluate(() =>
  new Promise<number[]>((resolve) => {
    const gaps: number[] = [];
    let start: number | null = null, last: number | null = null;
    const tick = (now: number) => {
      start ??= now;
      if (last !== null && now > last) gaps.push(now - last);
      last = now;
      if (now - start < 2000) requestAnimationFrame(tick);
      else resolve(gaps);
    };
    requestAnimationFrame(tick);
  }),
));

test("extended destructive session records frame and resource drift and restores @timing", async ({ context, serviceWorker: sw, timing }, info) => {
  test.skip(!timing, "extended soak uses the isolated nightly timing project");
  test.setTimeout(180_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = { dom: await serialize(page), looks: await pageLooks(page) };
  const cdp = await context.newCDPSession(page);
  const batches: unknown[] = [];
  let baseline: ResourceSample | null = null;
  let after: ResourceSample | null = null;
  try {
    baseline = await resources(cdp, true);
    await summon(sw, TOASTER);
    // Isolate destructive platforming from combat deaths. Combat soak is separate.
    await gameCall(sw, TOASTER, "setCombat", { bugMax: 0, spiderMax: 0 });
    await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
    const r = await page.evaluate(() => {
      const el = [...document.querySelectorAll(".mw-parser-output p")].find((p) => p.getBoundingClientRect().height > 140 && p.previousElementSibling?.localName === "p")!;
      el.scrollIntoView({ block: "center", behavior: "instant" });
      const b = el.getBoundingClientRect();
      return { left: b.left + scrollX, top: b.top + scrollY };
    });
    await gameCall(sw, TOASTER, "placeWizard", { x: r.left + 30, y: r.top + 90 - WIZARD.h });
    await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground).not.toBeNull();
    await expect.poll(async () => (await gameStatus(sw, TOASTER))?.props.pieces.live).toBeGreaterThan(10);
    for (let i = 0; i < 12 && (await gameStatus(sw, TOASTER))!.props.pieces.freed === 0; i++) {
      await page.keyboard.down("ArrowRight");
      await page.waitForTimeout(i === 0 ? 30 : 60);
      await page.keyboard.up("ArrowRight");
      await page.waitForTimeout(150);
      await page.keyboard.press("KeyX");
      await page.waitForTimeout(400);
    }
    await expect.poll(async () => (await gameStatus(sw, TOASTER))?.props.pieces.freed).toBeGreaterThan(0);
    // The same deterministic input script six times (~65 s of active play).
    // Report independent 2 s frame windows, not the game's capped startup array.
    for (let batch = 0; batch < 6; batch++) {
      // Re-enter different parts of this paragraph without ending the session:
      // churn the live zone rather than spending half the soak at the page edge.
      if (batch > 0) {
        await gameCall(sw, TOASTER, "placeWizard", {
          x: r.left + 30 + (batch % 3) * 90,
          y: r.top + 90 + Math.floor(batch / 3) * 26 - WIZARD.h,
        });
        await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground).not.toBeNull();
        await expect.poll(async () => (await gameStatus(sw, TOASTER))?.props.pieces.live).toBeGreaterThan(0);
      }
      for (let round = 0; round < 10; round++) {
        const key = round % 2 === 0 ? "ArrowRight" : "ArrowLeft";
        await page.keyboard.down(key);
        try {
          await page.keyboard.press("KeyX");
          await page.waitForTimeout(150);
          await page.keyboard.press("Space");
          await page.waitForTimeout(700);
        } finally { await page.keyboard.up(key); }
      }
      const frames = await fps(page);
      const s = (await gameStatus(sw, TOASTER))!;
      const debris = s.props.props.reduce((n, p) => n + p.atoms, 0);
      batches.push({ batch, frames, resources: await resources(cdp, false), pieces: s.props.pieces, debris, staticBodies: s.props.statics.alive });
      expect(s.playing).toBe(true);
      expect(s.props.pieces.live).toBeLessThanOrEqual(DEFAULT_PIECE_PHYSICS.maxPieces);
      expect(s.props.statics.alive).toBeLessThanOrEqual(DEFAULT_PROP_PHYSICS.maxStaticBodies);
      expect(s.props.pieces.aborted).toBe(0);
      // P1's current drawn-atom cap, not an invented byte or timing threshold.
      expect(debris).toBeLessThanOrEqual(30);
      expect(s.props.holes.text).toBe(debris);
    }
    expect((await gameStatus(sw, TOASTER))!.props.pieces.freed, "more than a single initial break during the soak").toBeGreaterThanOrEqual(2);
    await toggleGame(sw, TOASTER);
    await idle(page, sw, TOASTER, before);
    after = await resources(cdp, true);
    // Full cold-to-warm heap/render counts are diagnostic here, not a
    // fabricated threshold: the warmed same-page test is the resource gate.
  } finally {
    await info.attach("destruction-soak.json", { body: JSON.stringify({ baseline, batches, after }), contentType: "application/json" });
    await cdp.detach();
  }
});
