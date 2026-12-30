// Consent and stats end to end (M1 PR I; ADR-021, decision 7; extension doc,
// Sections 8 and 10.2). The e2e build's endpoint is a local sink (.env.e2e) that
// answers CORS for the extension's origin, as the real one must: no host
// permission is added for it. Nothing arrives before consent; after it, only
// closed-list samples and scrubbed crash reports, with no URLs, titles, IDs or text.
// Keyboard only.
import { readFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { FRAME_MS_BUCKETS, METRIC_NAMES, METRICS_VERSION } from "@webwiz/protocol";
import { articleUrl, expect, gameCall, gameStatus, pierceTexts, test, toggleGame } from "./fixtures";

const MESSAGES = JSON.parse(readFileSync(new URL("../public/_locales/en/messages.json", import.meta.url), "utf8")) as Record<string, { message: string }>;
const t = (key: string) => MESSAGES[key]!.message;
const KETTLE = articleUrl("Clockwork_kettle");
const SINK_PORT = 47913; // .env.e2e

type Batch = { v: number; samples: { metric: string; value: number }[]; crashes: { errorClass: string }[] };

test.use({ consentAnswered: false });
test.describe.configure({ mode: "serial" });

let sink: Server;
const posts: { origin: string | undefined; body: string }[] = [];

test.beforeAll(async () => {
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
  await new Promise<void>((resolve) => sink.listen(SINK_PORT, "127.0.0.1", resolve));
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
