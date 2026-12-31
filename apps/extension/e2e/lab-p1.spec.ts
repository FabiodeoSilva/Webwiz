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
  // p1's sections on one walk (moving and walls first), the heavy room (#287) among them, none of the
  // preview-only ones.
  await expect(page.locator("#rooms li")).toHaveCount(12);
  await expect(page.locator("#decor .beacon")).toHaveCount(12);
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
  // Two jumps on the open sand (two tries), then the run, which ends under the low stone.
  await page.keyboard.press("w"); await page.waitForTimeout(1200);
  await page.keyboard.down("w"); await page.waitForTimeout(500); await page.keyboard.up("w"); await page.waitForTimeout(1200);
  await page.keyboard.down("d"); await page.waitForTimeout(1500); await page.keyboard.up("d");
  await page.keyboard.down("c"); await page.waitForTimeout(400); await page.keyboard.up("c"); // crouched: his height is read
  await page.waitForTimeout(1200);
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
  // Every check has its reading now (part 2): the crouch's height, beside its check, lower than him standing.
  const crouched = /C crouches him under the low stone \(not tried\) — crouched height (\d\.\d\d) m/.exec(text);
  expect(crouched).not.toBeNull();
  expect(Number(crouched![1])).toBeLessThan(1.5);
  expect(text).toContain("Pressing toward the pillar in the air, he slides down it (not tried) — wall slide –");
  // Part 3: every try, what the lab suggests against what the settings say, and the last jump's trace.
  expect(text).toMatch(/A held jump rises \d\.\d\d m \(not tried\) — rise \d\.\d\d m · tries \d\.\d\d, \d\.\d\d m · suggests [✓✗] \(\d\.\d\d m of \d\.\d\d m, [+−±]\d+%\)/);
  expect(text).toMatch(/\n {3}last jump, every 0\.1 s: 0\.00( \d\.\d\d){4,} m\n/);
  expect(text).toMatch(/A held jump rises \d\.\d\d m .* tries \d\.\d\d, \d\.\d\d m · suggests ✓/); // held on the open sand, it rises as the settings say
  expect(new URL(page.url()).searchParams.get("tries")).toMatch(/moves\.jump:[\d.]+~[\d.]+/);
  expect(text).toContain("\nStats\n");
});

test("the lab's readings count game time (slow motion reads true) and keep a set per settings", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await page.setViewportSize({ width: 1440, height: 900 });
  type G = { status(): { scan: { total: number } }; setTimeScale?(s: number): void };
  const game = "__webwizGame";
  const ready = () => page.evaluate((k) => (((globalThis as unknown as Record<string, G | undefined>)[k])?.status().scan.total ?? 0) > 0, game);
  const report = async () => { await page.locator("#report").dispatchEvent("click"); return (await page.locator("#report").getAttribute("data-text"))!; };
  const topSpeed = (text: string) => Number(/\n {3}measured[^:\n]*: top speed (\d\.\d\d) m\/s/.exec(text)?.[1] ?? NaN);
  await page.goto(`chrome-extension://${new URL(serviceWorker.url()).host}/options.html?chamber=moves`);
  await expect.poll(ready, { timeout: 15_000 }).toBe(true);
  await page.waitForTimeout(800);
  // At ¼ speed, a long run on D: his top speed reads his real run, not a quarter of it.
  await page.evaluate((k) => ((globalThis as unknown as Record<string, G | undefined>)[k])?.setTimeScale?.(0.25), game);
  await page.keyboard.down("d"); await page.waitForTimeout(4000); await page.keyboard.up("d");
  await page.evaluate((k) => ((globalThis as unknown as Record<string, G | undefined>)[k])?.setTimeScale?.(1), game);
  const slow = topSpeed(await report());
  expect(slow).toBeGreaterThan(1.6); // walk 1.75 m/s, run 2.31 m/s; a quarter would be under 0.6
  expect(slow).toBeLessThan(2.6);
  // A setting that moves him changes: what was measured becomes its own set, labelled, and the readings start again.
  await page.locator("#tab-settings").click();
  await page.locator(".set[data-setting=runSpeed] input").fill("400");
  const after = await report();
  expect(after).toMatch(/\n {3}measured \(with Run \d\.\d\d m\/s\): nothing yet/);
  expect(after).toMatch(/\n {3}measured before \(every setting as shipped\): top speed \d\.\d\d m\/s/);
  // And it rides in the URL across a Reset.
  await page.locator("#tray-close").click();
  await page.locator("#reset").click();
  await page.waitForURL(/earlier=/);
  await expect.poll(ready, { timeout: 15_000 }).toBe(true);
  expect(await report()).toMatch(/\n {3}measured before \(every setting as shipped\): top speed \d\.\d\d m\/s/);
});
