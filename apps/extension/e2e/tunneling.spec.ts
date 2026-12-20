// Slice 3f (extension doc, Section 5.8): props thrown at the speed cap never pass
// through a single text line. The Level comes from the game's scan of the longest
// captured pages at density A (a platform per line of text); the throws run in
// Node through sim's Planck wrapper (support/tunneling.ts). Its own project, run in
// CI's start-up job (the gates job has no minute to spare); the latency build would
// add nothing to pure physics.
import { manifest, pageHtml } from "@webwiz/test-fixtures";
import type { LevelInput } from "@webwiz/sim";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";
import { measureTunneling, WIDE_LINE_PX } from "./support/tunneling";

const LONGEST = [...manifest().pages.filter((p) => p.engine === "legacy")]
  .sort((a, b) => pageHtml(b).length - pageHtml(a).length)
  .slice(0, 3)
  .map((p) => p.pageName);

for (const name of LONGEST) {
  test(`${name}: no prop thrown at the speed cap passes through a line`, async ({ context, serviceWorker }, info) => {
    test.setTimeout(120_000);
    const url = articleUrl(name);
    const page = await context.newPage();
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.goto(url);
    await toggleGame(serviceWorker, url);
    await gameCall(serviceWorker, url, "setDensity", "A");
    await expect.poll(async () => {
      const s = (await gameStatus(serviceWorker, url))?.scan;
      return s !== undefined && s.total > 0 && s.scanned === s.total;
    }, { timeout: 30_000 }).toBe(true);
    const level = (await gameCall<LevelInput>(serviceWorker, url, "level"))!;
    expect(level.platforms.length).toBeGreaterThan(200);

    const r = measureTunneling(level);
    console.log(
      `${name} tunneling at ${r.speedPx.toFixed(0)} px/s: ${r.passThroughs} pass-throughs in ${r.throws} throws onto ${r.lines} lines ` +
        `(landed ${r.landed}, bounced or slid off ${r.other}, unsettled ${r.timeout}; on lines ≥ ${WIDE_LINE_PX} px ${r.wideLanded} of ${r.wideThrows}; ${r.skippedInSolid} not thrown, starting inside a solid)`,
    );
    // On a pass-through, keep the scanned Level: the measurement replays exactly from it.
    if (r.passThroughs > 0 || r.wideLanded / r.wideThrows <= 0.75) {
      await info.attach(`${name}-level.json`, { body: JSON.stringify(level), contentType: "application/json" });
      await info.attach(`${name}-outcomes.json`, { body: JSON.stringify(r), contentType: "application/json" });
    }
    expect(r.landed + r.other + r.timeout + r.passThroughs).toBe(r.throws);
    expect(r.examples).toEqual([]);
    expect(r.passThroughs).toBe(0);
    expect(r.throws).toBeGreaterThan(1000);
    expect(r.wideLanded / r.wideThrows).toBeGreaterThan(0.75); // most throws onto lines wider than a table cell really hit them
  });
}
