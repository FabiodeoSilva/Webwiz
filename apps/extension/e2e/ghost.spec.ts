// Spike S12, ghost runs (ADR-021, decision 8; M1 plan J): a run recorded at 1280 px
// in the multiplayer format, kept on the device, then replayed through the pause
// menu's "Race your echo" at 768, 1280 and 1920 px. Screenshots and a video of each
// replay go to s12-replays/ (a CI artifact) for testers to judge: hops at line
// breaks, jumps that fit, objects landing on the same words. The checks here are the
// countable part: every position placed, the thrown object at rest on its words.
import { mkdirSync, rmSync } from "node:fs";
import type { Page, Worker } from "@playwright/test";
import { ghostBytes, ghostPositions, isGhostRun, MAX_GHOST_BYTES, type GhostRun } from "@webwiz/protocol";
import { articleUrl, expect, gameCall, gameStatus, pressMenu, test, toggleGame } from "./fixtures";
import { headingPoint } from "./support/grab";

const TOASTER = articleUrl("Toaster");
const OUT = "s12-replays";
const WIDTHS = [768, 1280, 1920] as const;

test.describe.configure({ mode: "serial" });
// Playwright's own copies of the videos: each is saved under its width's name.
test.afterAll(() => rmSync(`${OUT}/raw`, { recursive: true, force: true }));

/** The run recorded by the first test, replayed by the others (one worker, in order). */
let recorded: GhostRun | null = null;

const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

const summon = async (page: Page, sw: Worker) => {
  await page.goto(TOASTER);
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
  // The whole page scanned: positions on the sidebar place only once its lines are in the level (M2 G1).
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.scan.complete, { timeout: 20_000 }).toBe(true);
};

const storedRuns = (sw: Worker) =>
  sw.evaluate(async () => {
    const local = (globalThis as unknown as { chrome: { storage: { local: { get(k: string): Promise<Record<string, unknown>> } } } }).chrome.storage.local;
    const record = (await local.get("ghostRuns"))["ghostRuns"] as { pages: { runs: unknown[] }[] } | undefined;
    return record?.pages.flatMap((p) => p.runs) ?? [];
  });

test("a run is recorded at 10 Hz with its props' messages, and kept on the device when the game ends", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await summon(page, serviceWorker);
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));

  // Run right with a few jumps, grab the first heading, throw it, run back.
  await page.keyboard.down("ArrowRight");
  for (let i = 0; i < 3; i++) {
    await page.waitForTimeout(500);
    await page.keyboard.press("Space");
  }
  await page.keyboard.up("ArrowRight");
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");
  await page.waitForTimeout(400);
  // Turn round first: he ran into a box's border, and a held heading there is inside it; a
  // release inside a wall is refused (ADR-031, triage ruling 3).
  await page.keyboard.down("ArrowLeft");
  await page.waitForTimeout(300);
  await page.keyboard.up("ArrowLeft");
  await page.keyboard.press("KeyE"); // throw what's held
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase, { timeout: 10_000 }).toBe("resting");
  await page.keyboard.down("ArrowLeft");
  await page.waitForTimeout(1200);
  await page.keyboard.up("ArrowLeft");
  await page.waitForTimeout(600);

  const run = (await gameCall<GhostRun | null>(serviceWorker, TOASTER, "ghostRun"))!;
  expect(isGhostRun(run)).toBe(true);
  expect(ghostBytes(run)).toBeLessThanOrEqual(MAX_GHOST_BYTES);
  expect(run.widthPx).toBe(1280);
  expect((await status(serviceWorker)).ghost.recording!.frames).toBeGreaterThan(40); // over 4 s at 10 Hz
  expect(run.events.map((e) => e.kind)).toEqual(["grab", "throw", "settle"]);
  const thrown = run.events[1]!;
  expect(thrown.kind === "throw" && thrown.throw.flightMs).toBeGreaterThan(0);

  await toggleGame(serviceWorker, TOASTER); // dismiss: the run is kept
  await expect.poll(() => storedRuns(serviceWorker)).toHaveLength(1);
  recorded = (await storedRuns(serviceWorker))[0] as GhostRun;
  expect(recorded.events).toHaveLength(3);
  // Nothing left the device: only the page's own requests (Wikipedia, its images).
  expect(requests.filter((u) => !/^https:\/\/([a-z0-9-]+\.)?(wikipedia|wikimedia)\.org\//.test(u) && !u.startsWith("data:"))).toEqual([]);
});

for (const width of WIDTHS) {
  test.describe(`at ${width} px`, () => {
    test.use({ filmed: { dir: `${OUT}/raw`, width, height: 900 } });

    test(`the echo replays the run on the same words, and testers get screenshots and a video`, async ({ context, serviceWorker }) => {
      expect(recorded, "the recording test runs first").not.toBeNull();
      const run = recorded!;
      mkdirSync(OUT, { recursive: true });
      // The run as the worker keeps it, so the pause menu's button finds it.
      await serviceWorker.evaluate(async (r) => {
        const local = (globalThis as unknown as { chrome: { storage: { local: { set(v: unknown): Promise<void> } } } }).chrome.storage.local;
        await local.set({ ghostRuns: { rev: 1, pages: [{ lang: r.page.lang, pageId: r.page.pageId, runs: [r] }] } });
      }, run);
      const page = context.pages()[0] ?? (await context.newPage());
      await summon(page, serviceWorker);
      await pressMenu(page, "echo");
      await expect.poll(async () => (await status(serviceWorker)).ghost.replay?.frames ?? 0).toBeGreaterThan(0);

      const durationMs = (await status(serviceWorker)).ghost.replay!.of * 100;
      const shots = 4;
      for (let i = 0; i < shots; i++) {
        await page.waitForTimeout(durationMs / shots);
        await page.screenshot({ path: `${OUT}/replay-${width}px-${i + 1}.png` });
      }
      // Read the replay once, where its prop is resting: the echo clears its props 1.5 s
      // after the run ends, so a second read under load can find none.
      let seen: Awaited<ReturnType<typeof status>>["ghost"]["replay"] = null;
      await expect.poll(async () => {
        seen = (await status(serviceWorker)).ghost.replay;
        return seen?.props[0]?.mode ?? "gone";
      }, { timeout: 10_000 }).toBe("resting");
      const replay = seen!;
      // Every position's words are on this page, at this width. The run ends walking off the
      // article onto the left sidebar (the table of contents): since M2 G1 those positions hang
      // on the sidebar's elements, and at 768 px, where Vector 2022 hides the sidebar, exactly
      // those place nothing.
      const onElements = ghostPositions(run).filter((p) => "el" in (p.mode === "ground" ? p.at.block : p.ref.block)).length;
      const sidebarShown = await page.evaluate(() => {
        const r = document.querySelector(".vector-toc")?.getBoundingClientRect();
        return r !== undefined && r.width > 0 && r.height > 0;
      });
      expect(replay.unplaced).toBe(sidebarShown ? 0 : onElements);
      expect(replay.frames).toBe(replay.of);

      // The thrown heading rests over the words it landed on at 1280 px.
      const settle = run.events.find((e) => e.kind === "settle")!;
      const rest = settle.kind === "settle" && "on" in settle.settle.rest ? settle.settle.rest.on : null;
      if (rest?.kind === "text") {
        // Over one of that block's lines at this width: within its run of text, at its top (the echo's prop sits 9 px up).
        const at = replay.props[0]!.at!;
        const onIt = await page.evaluate(
          ({ x, y, quote }) => {
            const blocks = [...document.querySelectorAll(".mw-parser-output :is(p, li, dd, h2, h3, h4, figcaption, blockquote)")];
            const block = blocks.find((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim().startsWith(quote));
            if (!block) return "no block starts with the quote";
            const r = document.createRange();
            r.selectNodeContents(block);
            const lines = [...r.getClientRects()].map((q) => ({ x0: q.left + scrollX, x1: q.right + scrollX, top: q.top + scrollY }));
            return lines.some((l) => x >= l.x0 - 2 && x <= l.x1 + 2 && Math.abs(y + 9 - l.top) <= 6) ? "on it" : JSON.stringify({ x, y, lines: lines.slice(0, 12) });
          },
          { ...at, quote: rest.block.quote.slice(0, 12) },
        );
        expect(onIt).toBe("on it");
      }
      await page.screenshot({ path: `${OUT}/replay-${width}px-rest.png` });
      await expect.poll(async () => (await status(serviceWorker)).ghost.replay?.finished, { timeout: 15_000 }).toBe(true);
      const video = page.video();
      await page.close();
      await video?.saveAs(`${OUT}/replay-${width}px.webm`);
      await video?.delete();
    });
  });
}
