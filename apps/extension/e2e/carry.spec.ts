// Props (ADR-024, decision 3; M1 plan P2): one character grabbed leaves a hole of one
// character; a prop in hand is drawn from the wizard as drawn, so its offset over him
// stays the same frame by frame while he runs. Sloped surfaces are tested in sim.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";
import { headingPoint } from "./support/grab";

const TOASTER = articleUrl("Toaster");
const WIZARD = { w: 18, h: 44 };

const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

const start = async (page: Page, sw: Worker) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 15_000 }).toBe("platform");
};

/** A letter of plain text in the first long paragraph, and a place to stand over that paragraph's first line (document px). */
const letterAndLine = (page: Page) =>
  page.evaluate((wizardH) => {
    for (const p of document.querySelectorAll(".mw-parser-output > p")) {
      if ((p.textContent ?? "").length < 400) continue;
      const r = document.createRange();
      for (const n of p.childNodes) {
        if (!(n instanceof Text)) continue;
        const i = n.data.search(/\p{L}{6}/u);
        if (i < 0) continue;
        p.scrollIntoView({ block: "center" });
        r.setStart(n, i + 2);
        r.setEnd(n, i + 3);
        const b = r.getBoundingClientRect();
        r.selectNodeContents(p);
        const first = [...r.getClientRects()].filter((q) => q.width > 0)[0]!;
        return {
          letter: { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY },
          stand: { x: first.left + 20 + scrollX, y: first.top + scrollY - wizardH - 10 },
        };
      }
    }
    throw new Error("no long paragraph");
  }, WIZARD.h);

test("one character grabbed leaves a hole of one character", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await start(page, serviceWorker);
  const { letter } = await letterAndLine(page);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", { ...letter, grain: "character" })).not.toBeNull();
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");
  const s = await status(serviceWorker);
  expect(s.props.props[0]).toMatchObject({ kind: "word", chars: 1 });
  expect(s.props.holes).toMatchObject({ open: 1, text: 1, textChars: [1] });
});

test("the prop in hand keeps its drawn place over the wizard, frame by frame, while he runs", async ({ context, serviceWorker }) => {
  const page = await context.newPage();
  await start(page, serviceWorker);
  expect(await gameCall(serviceWorker, TOASTER, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await status(serviceWorker)).props.props[0]?.phase).toBe("carried");
  const { stand } = await letterAndLine(page);
  expect(await gameCall(serviceWorker, TOASTER, "placeWizard", stand)).toBe(true);
  await expect.poll(async () => (await status(serviceWorker)).wizard.onGround).toBe(true);
  const before = (await status(serviceWorker)).props.carry!.frames;
  const x0 = (await status(serviceWorker)).wizard.x;
  await page.keyboard.down("KeyD");
  await page.waitForTimeout(1000);
  await page.keyboard.up("KeyD");
  const s = await status(serviceWorker);
  expect(s.wizard.x - x0).toBeGreaterThan(100); // he ran
  expect(s.props.carry!.frames - before).toBeGreaterThan(30);
  expect(s.props.carry!.maxDriftPx).toBeLessThan(0.5);
});
