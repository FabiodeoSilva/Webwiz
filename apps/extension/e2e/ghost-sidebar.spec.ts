// M2 G1 (ADR-024 amendment 1): ghost positions outside the article hang on their
// element (its structural path from `body`, a spot across its lines, an offset), not
// the nearest article line. A run recorded at 1280 px walking on the left sidebar
// (Vector 2022's table of contents) replays on the sidebar at 1280 and 1920 px. At
// 768 px the skin hides the sidebar, so those positions place nothing: the echo
// holds, and is never drawn over the article.
import type { Page, Worker } from "@playwright/test";
import { fromBase64, ghostPositions, isGhostRun, packFrames, toBase64, unpackFrames, type GhostRun } from "@webwiz/protocol";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");
const SIDEBAR = ".vector-toc";
/** The wizard's (and the echo's) size in the default tuning. */
const W = 18;
const H = 44;

test.describe.configure({ mode: "serial" });

/** The recorded run from its first position on the sidebar: the walk there began on the article. */
let recorded: GhostRun | null = null;
const onElement = (p: ReturnType<typeof ghostPositions>[number]) => "el" in (p.mode === "ground" ? p.at.block : p.ref.block);

const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

/** Summoned, with the whole page scanned (the sidebar's lines are in the level). */
const summon = async (page: Page, sw: Worker, width: number) => {
  await page.setViewportSize({ width, height: 900 });
  await page.goto(TOASTER);
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
  await expect.poll(async () => (await status(sw)).scan.complete, { timeout: 20_000 }).toBe(true);
};

/** The sidebar's box in document px, or null when the skin doesn't show it at this width. */
const sidebarBox = (page: Page) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel);
    const r = el?.getBoundingClientRect();
    if (!el || !r || r.width < 1 || r.height < 1 || getComputedStyle(el).visibility !== "visible") return null;
    return { x0: r.left + scrollX, x1: r.right + scrollX, y0: r.top + scrollY, y1: r.bottom + scrollY };
  }, SIDEBAR);

test("a run on the sidebar anchors to the sidebar's elements, by their path from body", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await summon(page, serviceWorker, 1280);
  const side = (await sidebarBox(page))!;
  expect(side, "the sidebar shows at 1280 px").not.toBeNull();
  // Drop the wizard onto the table of contents' "Types" entry and walk along the sidebar's entries.
  const types = await page.evaluate((sel) => {
    const entry = [...document.querySelectorAll(`${sel} .vector-toc-text`)].find((el) => (el.textContent ?? "").includes("Types"))!;
    const r = entry.getBoundingClientRect();
    return { x: r.left + scrollX + 20, y: r.top + scrollY };
  }, SIDEBAR);
  expect(await gameCall(serviceWorker, TOASTER, "placeWizard", { x: types.x - W / 2, y: types.y - H - 4 })).toBe(true);
  await expect.poll(async () => (await status(serviceWorker)).wizard.onGround, { timeout: 5_000 }).toBe(true);
  await page.waitForTimeout(800);
  await page.keyboard.down("ArrowRight");
  await page.waitForTimeout(250);
  await page.keyboard.up("ArrowRight");
  await page.waitForTimeout(500);
  await page.keyboard.press("Space"); // a hop, landing on the sidebar again
  await page.waitForTimeout(1200);

  const run = (await gameCall<GhostRun | null>(serviceWorker, TOASTER, "ghostRun"))!;
  expect(isGhostRun(run)).toBe(true);
  const positions = ghostPositions(run);
  const first = positions.findIndex(onElement);
  expect(first, "positions on the sidebar hang on elements").toBeGreaterThanOrEqual(0);
  const onSidebar = positions.slice(first);
  expect(onSidebar.length).toBeGreaterThan(20); // over 2 s at 10 Hz
  expect(onSidebar.every(onElement), "every position after landing on the sidebar is on an element").toBe(true);
  expect(onSidebar.some((p) => p.mode === "ground")).toBe(true);
  for (const b of run.blocks) if ("el" in b) expect(b.el).toMatch(/^body(?: > \*:nth-child\(\d+\))+$/);

  await toggleGame(serviceWorker, TOASTER); // dismiss: the run is kept
  const kept = () =>
    serviceWorker.evaluate(async () => {
      const local = (globalThis as unknown as { chrome: { storage: { local: { get(k: string): Promise<Record<string, unknown>> } } } }).chrome.storage.local;
      const record = (await local.get("ghostRuns"))["ghostRuns"] as { pages: { runs: unknown[] }[] } | undefined;
      return record?.pages.flatMap((p) => p.runs).length ?? 0;
    });
  await expect.poll(kept).toBe(1);
  recorded = { ...run, frames: toBase64(packFrames(unpackFrames(fromBase64(run.frames)).slice(first))), events: [] };
  expect(isGhostRun(recorded)).toBe(true);
  await page.close();
});

for (const width of [768, 1280, 1920] as const) {
  test(`replayed at ${width} px, the echo stays on the sidebar (or holds where the skin hides it)`, async ({ context, serviceWorker }) => {
    expect(recorded, "the recording test runs first").not.toBeNull();
    const page = await context.newPage();
    await summon(page, serviceWorker, width);
    const side = await sidebarBox(page);
    expect(await gameCall(serviceWorker, TOASTER, "replayRun", recorded)).not.toBe(false);
    const feet: { x: number; y: number }[] = [];
    await expect
      .poll(
        async () => {
          const s = await status(serviceWorker);
          const echo = s.ghost.replay?.echo;
          if (echo) feet.push({ x: echo.x + W / 2, y: echo.y + H });
          return s.ghost.replay?.finished ?? true;
        },
        { timeout: 30_000, intervals: [100] },
      )
      .toBe(true);
    const replay = (await status(serviceWorker)).ghost.replay;
    if (width === 768) {
      expect(side, "Vector 2022 hides the sidebar at 768 px").toBeNull();
      // No position places: the echo is never drawn, least of all on the article's words.
      expect(feet).toEqual([]);
      expect(replay!.unplaced).toBe(replay!.of);
      return;
    }
    expect(side).not.toBeNull();
    expect(feet.length).toBeGreaterThan(5);
    for (const f of feet) expect(f.x >= side!.x0 - 12 && f.x <= side!.x1 + 12, `${JSON.stringify(f)} outside ${JSON.stringify(side)}`).toBe(true);
    expect(replay!.unplaced).toBe(0);
    await page.close();
  });
}
