// Slice 3 (extension doc, Section 5.8): grab, carry, throw, settle and heal through
// the local room authority, at 0 ms and, in the latency build, 250 ms (ADR-011).
// Nothing happens before the authority confirms (the grab's round trip is the
// latency gate, latency.spec.ts). The page is never changed: after a grab, a throw,
// a heal and a dismiss, its DOM is byte-identical to before.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame } from "./fixtures";
import { headingPoint } from "./support/grab";

const TOASTER = articleUrl("Toaster");
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

const playing = async (page: Page, sw: Worker) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");
};

test("throw, settle and heal home, each through the authority; the page is untouched", async ({ context, serviceWorker, expectedLatencyMs }) => {
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = await serialize(page);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");
  const obj = await gameCall<string | null>(serviceWorker, TOASTER, "grabAt", await headingPoint(page));
  expect(obj).not.toBeNull();
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");

  await page.keyboard.press("KeyE"); // throw
  const phases = new Set<string>();
  await expect
    .poll(
      async () => {
        const p = (await status(serviceWorker)).props.props[0]?.phase ?? "gone";
        phases.add(p);
        return p;
      },
      { timeout: 20_000, intervals: [50] },
    )
    .toBe("resting");
  expect([...phases].filter((p) => p !== "resting")).toContain("flying");
  if (expectedLatencyMs > 0) expect(phases.has("throwing") || phases.has("settling")).toBe(true);

  // Heals home after the healAfter tuning (25 s), through the authority, once its hole is clear.
  // Words it knocked loose on its way stay while he's on the page (L8); dismiss restores them.
  await expect.poll(async () => (await status(serviceWorker)).props.props.filter((p) => !p.item.startsWith("piece-")).length, { timeout: 40_000, intervals: [250] }).toBe(0);

  await toggleGame(serviceWorker, TOASTER); // dismiss
  await expect.poll(() => serialize(page)).toBe(before);
});

test("an empty spot or a citation marker gives nothing to grab", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await playing(page, serviceWorker);
  const marker = await page.evaluate(() => {
    const a = document.querySelector(".mw-parser-output sup.reference a")!;
    a.scrollIntoView({ block: "center" });
    const b = a.getBoundingClientRect();
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
  });
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", marker)).toBeNull();
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", { x: 3, y: 3 })).toBeNull();
  expect((await status(serviceWorker)).props.grabs).toEqual([]);
});
