// CI gate "start-up" (extension doc, Section 9; ADR-019 amendments 1 and 2): on every
// full-page fixture, in both engines,
// - the scan's units before playable, summed, within the fixture's counted limit: the
//   hard gate (work is counted; one summon's wall clock measures the runner as much
//   as the game);
// - summon → playable, the median of 5 summons: recorded, and in CI it fails only
//   above 1,000 ms, a catastrophe guard (amendment 2). The 500 ms budget is checked
//   on the reference machine before each tester build: `pnpm startup:reference`
//   sets STARTUP_BUDGET_MS=500.
// United States and List of tea companies are also reported in full: scan work before
// playable and minor collections during the summon (a sixth, traced summon whose time
// isn't used: a trace slows the browser).
import { cpus } from "node:os";
import { manifest } from "@webwiz/test-fixtures";
import type { Page } from "@playwright/test";
import { articleUrl, expect, gameStatus, test, toggleGame } from "./fixtures";

const SUMMONS = 5;
/** The median's limit: 1,000 ms in CI (a catastrophe guard), 500 ms on the reference machine. */
const BUDGET_MS = Number(process.env["STARTUP_BUDGET_MS"] ?? 1_000);
if (!(BUDGET_MS > 0)) throw new Error("STARTUP_BUDGET_MS must be a positive number of ms");
console.log(`start-up median limit ${BUDGET_MS} ms on ${cpus()[0]?.model ?? "unknown CPU"} × ${cpus().length}`);
const REPORTED = ["United_States", "List_of_tea_companies"];

// Scan units before playable, per fixture: 1.5x the most seen in 10 local runs
// (ADR-019 amendment 1). Changed only with that amendment; a failure means fixing the
// code, not raising a number. A fixture missing here fails, so a new one is calibrated
// in its own PR.
const UNIT_LIMIT: Record<string, number> = {
  // Calibrated 2026-12-10 (10 runs × 5 summons, local Chromium), with the boxes pass at one
  // unit per element (ADR-024, decision 6; it was eight): the most seen, then the limit.
  "Chinese_characters/legacy": 7830, // 5,220
  "Emoji/legacy": 5124, // 3,416
  "Hebrew_alphabet/legacy": 14342, // 9,561
  "Kettle/legacy": 1250, // 833
  "Kettle/parsoid": 1268, // 845
  "List_of_tea_companies/legacy": 2301, // 1,534
  "List_of_tea_companies/parsoid": 2355, // 1,570
  "Mount_Everest/legacy": 9210, // 6,140
  "Mount_Everest/parsoid": 9533, // 6,355
  "Photosynthesis/legacy": 4592, // 3,061
  "Photosynthesis/parsoid": 4647, // 3,098
  "Pythagorean_theorem/legacy": 4208, // 2,805
  "Pythagorean_theorem/parsoid": 4286, // 2,857
  "Toaster/legacy": 1637, // 1,091
  "Toaster/parsoid": 1661, // 1,107
  "United_States/legacy": 11934, // 7,956
  "United_States/parsoid": 12072, // 8,048
  // M2 S3's kitchen walk, calibrated 2026-12-10 the same way (10 runs × 5 summons, local Chromium).
  "Blender_(appliance)/legacy": 1274, // 849
  "Bread_machine/legacy": 894, // 596
  "Coffeemaker/legacy": 1259, // 839
  "Deep_fryer/legacy": 1065, // 710
  "Food_processor/legacy": 759, // 506
  "Juicer/legacy": 863, // 575
  "Rice_cooker/legacy": 1302, // 868
  "Waffle_iron/legacy": 1103, // 735
};

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)]!;
const p90 = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.ceil(xs.length * 0.9) - 1)]!;

const summon = async (page: Page, sw: Parameters<typeof gameStatus>[0], url: string) => {
  await page.goto(url);
  await toggleGame(sw, url);
  await expect.poll(async () => (await gameStatus(sw, url))?.playing, { timeout: 15_000 }).toBe(true);
  const { perf } = (await gameStatus(sw, url))!;
  await toggleGame(sw, url); // dismiss
  return perf;
};

for (const { pageName, engine } of manifest().pages) {
  const key = `${pageName}/${engine}`;
  test(`start-up on ${key}: median of ${SUMMONS} summons within ${BUDGET_MS} ms, scan units counted`, async ({ context, serviceWorker }) => {
    test.setTimeout(120_000);
    const url = articleUrl(pageName, engine);
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    const times: number[] = [];
    const units: number[] = [];
    const work = { layoutReads: 0, elementsWalked: 0, frames: 0 };
    for (let i = 0; i < SUMMONS; i++) {
      const perf = await summon(page, serviceWorker, url);
      times.push(perf.playableAfterMs!);
      units.push(perf.scanBeforePlayable.units);
      work.layoutReads = Math.max(work.layoutReads, perf.scanBeforePlayable.layoutReads);
      work.elementsWalked = Math.max(work.elementsWalked, perf.scanBeforePlayable.elementsWalked);
      work.frames = Math.max(work.frames, perf.scanBeforePlayable.frames);
    }
    let collections = "";
    if (REPORTED.includes(pageName)) {
      const cdp = await context.newCDPSession(page);
      let minor = 0, major = 0;
      cdp.on("Tracing.dataCollected", (e) => {
        for (const event of e.value as unknown as { name?: string }[]) {
          if (event.name === "MinorGC") minor++;
          if (event.name === "MajorGC") major++;
        }
      });
      let tracing = false;
      const stopTrace = async () => {
        if (!tracing) return;
        const done = new Promise<{ dataLossOccurred?: boolean }>(resolve => cdp.once("Tracing.tracingComplete", resolve));
        await cdp.send("Tracing.end");
        tracing = false;
        expect((await done).dataLossOccurred, "Chromium trace lost data").not.toBe(true);
      };
      try {
        await cdp.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-v8.gc", transferMode: "ReportEvents" });
        tracing = true;
        await summon(page, serviceWorker, url);
        await stopTrace();
      } finally {
        try { await stopTrace(); } finally { await cdp.detach(); }
      }
      collections = `; minor collections in a traced summon ${minor}, major ${major}`;
    }
    console.log(
      `${key}: summon → playable median ${median(times).toFixed(0)} ms, p90 ${p90(times).toFixed(0)} ms (${times.map((t) => t.toFixed(0)).join(", ")}); ` +
        `scan before playable: units ${Math.max(...units)} (limit ${UNIT_LIMIT[key] ?? "none"}), most ${work.layoutReads} layout reads, ${work.elementsWalked} elements, ${work.frames} frames${collections}`,
    );
    expect(median(times)).toBeLessThanOrEqual(BUDGET_MS);
    expect(UNIT_LIMIT[key], `${key} has no calibrated scan-unit limit`).toBeDefined();
    expect(Math.max(...units), `${key} scan units before playable`).toBeLessThanOrEqual(UNIT_LIMIT[key]!);
  });
}
