// The owner's playtest ZIP is built with the p1 preset. Its lab (#252) must start the game:
// a lab gated on the preview preset opened to an empty hall in that ZIP.
import { expect, test } from "./fixtures";

test("the p1 playtest lab summons Jay, who walks, and shows only p1's sections", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 900 });
  const id = new URL(serviceWorker.url()).host;
  const status = () => page.evaluate(() => (globalThis as unknown as { __webwizGame?: import("../lib/game-instance").GameInstance }).__webwizGame?.status() ?? null);
  await page.goto(`chrome-extension://${id}/options.html`);
  await expect.poll(async () => {
    const s = await status();
    return !!s && s.scan.total > 0 && s.scan.scanned === s.scan.total;
  }, { timeout: 15_000 }).toBe(true);
  const before = (await status())!.wizard.x;
  await page.keyboard.down("d");
  await expect.poll(async () => (await status())?.wizard.x ?? before).toBeGreaterThan(before + 4);
  await page.keyboard.up("d");
  // p1's nine sections on one walk (moving and walls first), none of the preview-only ones.
  await expect(page.locator("#rooms li")).toHaveCount(9);
  await expect(page.locator("#decor .beacon")).toHaveCount(9);
  await expect(page.locator("hr[data-specimen^=rule-]")).toHaveCount(0);
});

test("the lab's readings survive a Reset into the report (owner, 2026-12-27: \"it does not have the stats\")", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  type G = { status(): { scan: { total: number } } };
  const ready = () => page.evaluate(() => ((globalThis as unknown as { __webwizGame?: G }).__webwizGame?.status().scan.total ?? 0) > 0);
  await page.goto(`chrome-extension://${new URL(serviceWorker.url()).host}/options.html?chamber=moves`);
  await expect.poll(ready, { timeout: 15_000 }).toBe(true);
  await page.waitForTimeout(800);
  await page.keyboard.down("d"); await page.waitForTimeout(1500); await page.keyboard.up("d");
  await page.keyboard.press("w"); await page.waitForTimeout(1200);
  // The URL carries what the section measured (about once a second), and Reset keeps it.
  await expect.poll(() => new URL(page.url()).searchParams.get("reads") ?? "", { timeout: 5000 }).toMatch(/^moves:\d/);
  await page.locator("#reset").click();
  await page.waitForURL(/chamber=moves/);
  await expect.poll(ready, { timeout: 15_000 }).toBe(true);
  expect(new URL(page.url()).searchParams.get("reads")).toMatch(/^moves:\d/);
  await page.locator("#report").dispatchEvent("click");
  const text = (await page.locator("#report").getAttribute("data-text"))!;
  expect(text).toMatch(/✓|·/);
  expect(text).toMatch(/top speed \d\.\d\d m\/s/); // the check's reading, from before the Reset
  expect(text).toMatch(/\n {3}measured: top speed \d\.\d\d m\/s · rise \d\.\d\d m/);
  expect(text).toMatch(/\n {3}measured: nothing yet/); // a section not visited says so
  expect(text).toContain("\nStats\n");
});
