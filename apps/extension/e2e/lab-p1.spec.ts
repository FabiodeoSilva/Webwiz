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
