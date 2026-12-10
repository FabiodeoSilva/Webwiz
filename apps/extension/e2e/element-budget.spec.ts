// The element-count gate (ADR-021, decision 10; plan D): the document layer never holds
// more than 100 elements while playing. On the longest fixture, with the outline and the reach ring showing and
// props thrown around (each prop is a view plus a click-catcher over its hole), the most the layer
// held at any after-frame check stays within the budget.
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";

const US = articleUrl("United_States");
const MAX_ELEMENTS = 100;
const THROWS = 6;

test("the document layer holds at most 100 elements while playing (United States)", async ({ context, serviceWorker, expectedLatencyMs }, info) => {
  test.skip(expectedLatencyMs > 0 || info.project.name === "timing", "the count doesn't depend on latency or timing");
  test.setTimeout(180_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(US);
  await toggleGame(serviceWorker, US);
  await expect.poll(async () => (await gameStatus(serviceWorker, US))?.wizard.ground, { timeout: 20_000 }).toBe("platform");

  // Headings down the page, each grabbed and thrown in turn, the wizard placed beside it.
  const count = await page.evaluate(() => [...document.querySelectorAll(".mw-parser-output h2, .mw-parser-output h3")].filter((h) => h.getClientRects().length > 0).length);
  expect(count).toBeGreaterThanOrEqual(THROWS);
  // A heading can fail to grab (under a sticky header, or no exact hole); the gate needs six throws, not these six.
  let thrown = 0;
  for (let i = 0; thrown < THROWS && i < THROWS * 3 && i * 2 < count; i++) {
    const p = await page.evaluate((k) => {
      const h = [...document.querySelectorAll(".mw-parser-output h2, .mw-parser-output h3")].filter((e) => e.getClientRects().length > 0)[k * 2]!;
      h.scrollIntoView({ block: "center", behavior: "instant" });
      const r = document.createRange();
      r.selectNodeContents(h);
      const b = r.getClientRects()[0]!;
      return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY, left: b.left + scrollX, top: b.top + scrollY };
    }, i);
    // Above the heading's text (visible surfaces end where the text does), landed before the
    // grab: the camera follows the wizard, so a wizard still falling takes the heading out of view.
    await gameCall(serviceWorker, US, "placeWizard", { x: p.left + 4, y: p.top - 60 });
    await expect.poll(async () => (await gameStatus(serviceWorker, US))!.wizard.onGround, { timeout: 5000 }).toBe(true);
    const obj = await gameCall<string | null>(serviceWorker, US, "grabAt", { x: p.x, y: p.y });
    if (!obj) continue;
    thrown++;
    await expect.poll(async () => (await gameStatus(serviceWorker, US))!.props.props.some((q) => q.obj === obj && q.phase === "carried")).toBe(true);
    await page.keyboard.press("KeyE");
    await expect.poll(async () => (await gameStatus(serviceWorker, US))!.props.props.find((q) => q.obj === obj)?.phase !== "carried").toBe(true);
  }
  expect(thrown, "props thrown").toBe(THROWS);
  await page.waitForTimeout(1500);
  const s = (await gameStatus(serviceWorker, US))!;
  console.log(`United_States: document layer held at most ${s.layer.maxElements} elements (now ${s.layer.elements}); ${s.props.props.length} props, ${s.targeting.targets.length} targets`);
  expect(s.props.props.length).toBeGreaterThanOrEqual(THROWS);
  expect(s.layer.maxElements).toBeGreaterThan(THROWS * 2);
  expect(s.layer.maxElements, "elements in the document layer while playing").toBeLessThanOrEqual(MAX_ELEMENTS);
});
