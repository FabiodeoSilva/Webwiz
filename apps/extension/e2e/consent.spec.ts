// Consent and stats end to end (M1 PR I; ADR-021, decision 7; extension doc,
// Sections 8 and 10.2). The e2e build's endpoint is a local sink (.env.e2e) that
// answers CORS for the extension's origin, as the real one must: no host
// permission is added for it. Nothing arrives before consent; after it, only
// closed-list samples and scrubbed crash reports, with no URLs, titles, IDs or text.
// Keyboard only.
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { FRAME_MS_BUCKETS, METRIC_NAMES, METRICS_VERSION } from "@webwiz/protocol";
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, pierceTexts, test, toggleGame } from "./fixtures";

const MESSAGES = JSON.parse(readFileSync(new URL("../public/_locales/en/messages.json", import.meta.url), "utf8")) as Record<string, { message: string }>;
const t = (key: string) => MESSAGES[key]!.message;
const KETTLE = articleUrl("Clockwork_kettle");
const TOASTER = articleUrl("Toaster");
/** The resume tests' second page, where consent changes while the first waits in the cache. */
const KETTLE_HOP = articleUrl("Kettle");
/** .env.e2e; the latency build has its own (package.json), so both projects can run this file at once. */
const sinkPort = (latencyMs: number) => (latencyMs === 250 ? 47914 : 47913);

type Batch = { v: number; samples: { metric: string; value: number }[]; crashes: { errorClass: string }[] };

test.use({ consentAnswered: false });
test.describe.configure({ mode: "serial" });

let sink: Server;
const posts: { origin: string | undefined; body: string }[] = [];

test.beforeAll(async ({}, info) => {
  const latencyMs = (info.project.use as { expectedLatencyMs?: number }).expectedLatencyMs ?? 0;
  sink = createServer((req, res) => {
    const cors = {
      "access-control-allow-origin": "*",
      "access-control-allow-methods": "POST",
      "access-control-allow-headers": "content-type",
      "access-control-allow-private-network": "true",
    };
    if (req.method === "OPTIONS") {
      res.writeHead(204, cors).end();
      return;
    }
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString("utf8")));
    req.on("end", () => {
      posts.push({ origin: req.headers.origin, body });
      res.writeHead(200, cors).end();
    });
  });
  await new Promise<void>((resolve) => sink.listen(sinkPort(latencyMs), "127.0.0.1", resolve));
});
test.afterAll(async () => {
  await new Promise<void>((resolve) => sink.close(() => resolve()));
});
test.beforeEach(() => {
  posts.length = 0;
});

/** Every batch is the closed shape, carries nothing about the page, and is returned parsed. */
const batches = (page: { lang: string; pageId: number; rev: number }): Batch[] =>
  posts.map(({ origin, body }) => {
    expect(origin).toMatch(/^chrome-extension:\/\//);
    for (const leak of ["wikipedia", "Clockwork", "kettle", "Injected fault", String(page.pageId), String(page.rev)]) expect(body).not.toContain(leak);
    const batch = JSON.parse(body) as Batch;
    expect(Object.keys(batch).sort()).toEqual(["crashes", "samples", "v"]);
    expect(batch.v).toBe(METRICS_VERSION);
    for (const s of batch.samples) {
      expect(Object.keys(s).sort()).toEqual(["metric", "value"]);
      expect(METRIC_NAMES).toContain(s.metric);
      expect(typeof s.value).toBe("number");
      if (s.metric === "frame_ms_bucket") expect(FRAME_MS_BUCKETS).toContain(s.value);
    }
    return batch;
  });
const metrics = (bs: Batch[]) => bs.flatMap((b) => b.samples.map((s) => s.metric));

test("the first summon asks; the game waits behind the card; nothing is sent before consent or after declining", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.goto(KETTLE);
  await toggleGame(serviceWorker, KETTLE);
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.menu).toBe("consent");
  const card = (await gameStatus(serviceWorker, KETTLE))!;
  expect(card.paused).toBe(true);
  const texts = await pierceTexts(context, page);
  for (const key of ["consentTitle", "consentIntro", "consentStats", "consentCrashes", "consentContinue"]) expect(texts).toContain(t(key));
  await page.waitForTimeout(300);
  expect((await gameStatus(serviceWorker, KETTLE))!.steps).toBe(card.steps); // no frames behind the card

  await page.keyboard.press("Enter"); // Play, with both switches off: declined
  expect(await gameStatus(serviceWorker, KETTLE)).toMatchObject({ paused: false, menu: null });
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))!.steps).toBeGreaterThan(card.steps);
  await toggleGame(serviceWorker, KETTLE); // dismiss: a batch would go now
  await toggleGame(serviceWorker, KETTLE); // the next summon doesn't ask again
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.playing).toBe(true);
  expect((await gameStatus(serviceWorker, KETTLE))!.menu).toBeNull();
  await toggleGame(serviceWorker, KETTLE);
  await page.waitForTimeout(500);
  expect(posts).toEqual([]);
});

test("with consent: closed-list samples and a scrubbed crash report reach the sink, and nothing else", async ({ context, serviceWorker }) => {
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.goto(KETTLE);
  await toggleGame(serviceWorker, KETTLE);
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.menu).toBe("consent");
  const ref = (await gameStatus(serviceWorker, KETTLE))!.page!;
  // Focus starts on Play: back to the crash reports switch, then the stats switch.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Space");
  await page.keyboard.press("Escape"); // Esc answers too, with the switches as set
  expect(await gameStatus(serviceWorker, KETTLE)).toMatchObject({ paused: false, menu: null });

  // The game sends one frame sample per 600 play frames (about 10 s at 60 fps, longer on a busy
  // runner): wait for it to reach the worker's buffer, or the sink, before the crash ends the game.
  // A crash drops a window not yet full, so checking after a fixed wait was a race (nightly, 2026-12-26).
  const buffered = () => serviceWorker.evaluate(async () => JSON.stringify(await (globalThis as unknown as { chrome: { storage: { local: { get(k: string): Promise<unknown> } } } }).chrome.storage.local.get("telemetryBuffer")));
  await expect.poll(async () => (await buffered()).includes('"frame_ms_bucket"') || metrics(batches(ref)).includes("frame_ms_bucket"), { timeout: 45_000 }).toBe(true);
  await gameCall(serviceWorker, KETTLE, "injectFault");
  await expect.poll(async () => metrics(batches(ref)), { timeout: 10_000 }).toContain("session_length_s");
  const after = batches(ref);
  expect(metrics(after)).toContain("frame_ms_bucket");
  expect(metrics(after)).not.toContain("summons"); // that summon came before the answer
  const crashes = after.flatMap((b) => b.crashes);
  expect(crashes).toHaveLength(1);
  expect(crashes[0]!.errorClass).toBe("Error");
  // Sent once: the worker could read the sink's answer. That takes the sink's CORS
  // headers (no host permission is added): without them it keeps resending.

  posts.length = 0;
  await toggleGame(serviceWorker, KETTLE);
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.playing).toBe(true);
  expect((await gameStatus(serviceWorker, KETTLE))!.menu).toBeNull();
  await toggleGame(serviceWorker, KETTLE);
  await expect.poll(async () => metrics(batches(ref)), { timeout: 10_000 }).toContain("session_length_s");
  expect(batches(ref).flatMap((b) => b.samples).find((s) => s.metric === "summons")).toEqual({ metric: "summons", value: 1 });
});

test("turning stats off in the pause menu's Privacy stops them", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.goto(KETTLE);
  await serviceWorker.evaluate(() => (globalThis as unknown as { __webwizE2E: { setConsent(change: { telemetry: boolean; crashReports: boolean }): Promise<unknown> } }).__webwizE2E.setConsent({ telemetry: true, crashReports: false }));
  await toggleGame(serviceWorker, KETTLE);
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.playing).toBe(true);
  // The summon's batch, sent with consent on (R3: delivered at once, outside the queue).
  const ref = (await gameStatus(serviceWorker, KETTLE))!.page!;
  await expect.poll(() => batches(ref).flatMap((b) => b.samples), { timeout: 10_000 }).toEqual([{ metric: "summons", value: 1 }]);
  posts.length = 0;
  await page.keyboard.press("Escape");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter"); // Privacy; focus on Back
  expect((await gameStatus(serviceWorker, KETTLE))!.menu).toBe("privacy");
  await page.keyboard.press("Shift+Tab"); // crash reports
  await page.keyboard.press("Shift+Tab"); // stats
  await page.keyboard.press("Space"); // off
  await page.keyboard.press("Escape");
  await expect.poll(() => serviceWorker.evaluate(() => (globalThis as unknown as { chrome: { storage: { local: { get(k: string): Promise<unknown> } } } }).chrome.storage.local.get("consent"))).toMatchObject({ consent: { consent: { telemetry: false, crashReports: false } } });
  expect((await gameStatus(serviceWorker, KETTLE))!.privacy).toEqual({ shown: { telemetry: false, crashReports: false }, sharesStats: false });
  await toggleGame(serviceWorker, KETTLE);
  await page.waitForTimeout(500);
  expect(posts).toEqual([]); // nothing after it went off: no session length
});

// R3 (external review 2026-12-30, finding 4) in the real extension: a page restored
// from the back/forward cache shows the worker's consent, not what it showed when it
// went into the cache. Here the player turns stats on while the page is away (on the
// next page, or in another tab); back on it, Privacy shows stats on, and the game
// shares them. Control: with nothing changed, it shows what it showed before.
// In this file, not its own: it turns stats on, and every e2e build sends to this
// file's sink, so no other test may share stats while this file's tests run (this
// file is serial; a test in a second worker would post into its sink).
test.describe("consent on resume", () => {
  test.use({ backForwardCache: true, consentAnswered: true });
  const setConsent = (sw: Worker, change: { telemetry?: boolean; crashReports?: boolean }) =>
    sw.evaluate((c) => (globalThis as unknown as { __webwizE2E: { setConsent(change: unknown): Promise<unknown> } }).__webwizE2E.setConsent(c), change);
  const playing = async (sw: Worker, url: string) => {
    await expect.poll(async () => (await gameStatus(sw, url))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
  };
  const restored = (page: Page) => page.evaluate(() => (window as unknown as { __kept?: number }).__kept === 1);

  /** Summons on Toaster, follows to Kettle (Toaster into the cache), changes consent there if asked, and comes back. */
  const awayAndBack = async (page: Page, sw: Worker, meanwhile: () => Promise<unknown>) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(TOASTER);
    await page.evaluate(() => ((window as unknown as { __kept?: number }).__kept = 1));
    await toggleGame(sw, TOASTER);
    await playing(sw, TOASTER);
    expect((await gameStatus(sw, TOASTER))!.privacy).toEqual({ shown: { telemetry: false, crashReports: false }, sharesStats: false });
    await page.goto(KETTLE_HOP);
    await playing(sw, KETTLE_HOP);
    await meanwhile();
    await page.goBack({ waitUntil: "commit" });
    expect(await restored(page)).toBe(true); // really from the cache
    await expect.poll(async () => (await gameStatus(sw, TOASTER))?.cache.resumed, { timeout: 15_000 }).toBe(1);
  };

  test("control: nothing changed while away, and Privacy shows what it showed", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await awayAndBack(page, serviceWorker, async () => undefined);
    expect((await gameStatus(serviceWorker, TOASTER))!.privacy).toEqual({ shown: { telemetry: false, crashReports: false }, sharesStats: false });
  });

  test("stats turned on while the page was away: back on it, Privacy shows them on, and the game shares them", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await awayAndBack(page, serviceWorker, () => setConsent(serviceWorker, { telemetry: true }));
    expect((await gameStatus(serviceWorker, TOASTER))!.privacy).toEqual({ shown: { telemetry: true, crashReports: false }, sharesStats: true });
  });

  // The withdrawal case (architect, 12-30, on group R): stats turned off on another page
  // must stay off when the player, back on the cached page, changes only crash reports.
  // Before R3 the menu sent both switches as it last showed them, turning stats back on.
  const storedConsent = (sw: Worker) =>
    sw.evaluate(async () => ((await (globalThis as unknown as { chrome: { storage: { local: { get(k: string): Promise<Record<string, unknown>> } } } }).chrome.storage.local.get("consent")).consent as { consent?: unknown } | undefined)?.consent);

  test("stats withdrawn on another page: back on the cached page, a change to crash reports leaves stats off", async ({ context, serviceWorker }) => {
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await setConsent(serviceWorker, { telemetry: true });
    await page.goto(TOASTER);
    await page.evaluate(() => ((window as unknown as { __kept?: number }).__kept = 1));
    await toggleGame(serviceWorker, TOASTER);
    await playing(serviceWorker, TOASTER);
    expect((await gameStatus(serviceWorker, TOASTER))!.privacy.shown).toEqual({ telemetry: true, crashReports: false });
    await page.goto(KETTLE_HOP);
    await playing(serviceWorker, KETTLE_HOP);
    await setConsent(serviceWorker, { telemetry: false }); // withdrawn while Toaster is in the cache
    await page.goBack({ waitUntil: "commit" });
    expect(await restored(page)).toBe(true);
    await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.cache.resumed, { timeout: 15_000 }).toBe(1);
    // Privacy, then crash reports on: the only switch the player touched.
    await page.keyboard.press("Escape");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter"); // Privacy; focus on Back
    expect((await gameStatus(serviceWorker, TOASTER))!.menu).toBe("privacy");
    await page.keyboard.press("Shift+Tab"); // crash reports
    await page.keyboard.press("Space"); // on
    await expect.poll(() => storedConsent(serviceWorker), { timeout: 10_000 }).toMatchObject({ telemetry: false, crashReports: true });
    expect((await gameStatus(serviceWorker, TOASTER))!.privacy).toEqual({ shown: { telemetry: false, crashReports: true }, sharesStats: false });
  });
});
