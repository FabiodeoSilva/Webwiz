// Real Chromium: an unambiguous uniform horizontal rule loses material via
// the normal solver -> cut -> same-body promotion path. Test setup adds an
// ordinary DOM source before summoning, never edits saved fixtures.
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame } from "./fixtures";
const TOASTER = articleUrl("Toaster");

test("P3: fracture a source rule, keep its DOM, and restore its paint", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const at = await page.evaluate(() => {
    const root = document.querySelector(".mw-parser-output")!;
    const rule = document.createElement("hr");
    rule.id = "p3-test-rule";
    Object.assign(rule.style, { display: "block", width: "240px", height: "1px", padding: "0", margin: "0 0 40px", border: "0", background: "rgb(20, 35, 50)", opacity: "1" });
    root.prepend(rule);
    rule.scrollIntoView({ block: "center", behavior: "instant" });
    const r = rule.getBoundingClientRect();
    return { x: r.left + scrollX + 12, y: r.top + scrollY + 0.5 };
  });
  const before = await serialize(page), looks = await pageLooks(page);
  const bodyBefore = await page.evaluate(() => new XMLSerializer().serializeToString(document.body));
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.playing, { timeout: 20_000 }).toBe(true);
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: at.x - 20, y: at.y - 44 });
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.props.pieces.rules ?? 0, { timeout: 15_000 }).toBeGreaterThan(0);
  await expect.poll(async () => {
    const s = (await gameStatus(serviceWorker, TOASTER))!;
    if (s.props.props.some(p => p.material && p.look === "strip")) return true;
    await gameCall(serviceWorker, TOASTER, "strikeMaterial", { x: at.x, y: at.y, vx: 0, vy: 512 });
    return false;
  }, { timeout: 10_000, intervals: [400] }).toBe(true);
  await expect.poll(() => page.locator("#p3-test-rule").evaluate(el => getComputedStyle(el).visibility)).toBe("hidden");
  expect(await page.evaluate(() => new XMLSerializer().serializeToString(document.body))).toBe(bodyBefore);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.playing ?? false, { timeout: 5000 }).toBe(false);
  expect(await serialize(page)).toBe(before);
  expect(await pageLooks(page)).toBe(looks);
  expect(await page.locator("#p3-test-rule").evaluate(el => getComputedStyle(el).visibility)).toBe("visible");
});
