// Slice 3 (extension doc, Section 5.8): grab, carry, throw, settle and heal through
// the local room authority, at 0 ms and, in the latency build, 250 ms (ADR-011).
// Nothing happens before the authority confirms (the grab's round trip is the
// latency gate, latency.spec.ts). The page is never changed: after a grab, a throw,
// a heal and a dismiss, its DOM is byte-identical to before.
//
// Deterministic setup (architect's ruling 5 on #203): no bugs or spiders, a short
// healAfter, and nothing left to chance about what rests in the heading's hole.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame, WIZARD } from "./fixtures";
import { headingBox, headingPoint } from "./support/grab";

const TOASTER = articleUrl("Toaster");
const HEAL_AFTER_S = 2;
const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;
type Box = { x: number; y: number; w: number; h: number };
type PropStatus = Awaited<ReturnType<typeof status>>["props"]["props"][number];

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
const boxOf = (p: PropStatus): Box => ({ x: p.at!.x - p.size.w / 2, y: p.at!.y - p.size.h / 2, w: p.size.w, h: p.size.h });

/** A paragraph that follows another, tall enough to stand in, scrolled to the middle: its box, document px. */
const paragraph = (page: Page) =>
  page.evaluate(() => {
    const el = [...document.querySelectorAll(".mw-parser-output p")].find((e) => e.getBoundingClientRect().height > 140 && e.previousElementSibling?.localName === "p")!;
    el.scrollIntoView({ block: "center", behavior: "instant" });
    const r = el.getBoundingClientRect();
    return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height };
  });

/** Summoned, standing, with combat off and a short healAfter: the page's DOM before. */
const playing = async (page: Page, sw: Worker) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = await serialize(page);
  await toggleGame(sw, TOASTER);
  await expect.poll(async () => (await gameStatus(sw, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");
  await gameCall(sw, TOASTER, "setCombat", { bugMax: 0, spiderMax: 0 });
  await gameCall(sw, TOASTER, "setHealAfter", HEAL_AFTER_S);
  return before;
};

const propNow = async (sw: Worker, obj: string) => (await status(sw)).props.props.find((p) => p.obj === obj);
const restingAt = async (sw: Worker, obj: string) => {
  await expect.poll(async () => { const p = await propNow(sw, obj); return p?.phase === "resting" ? "resting" : JSON.stringify([p?.phase, p?.plane, p?.at, p?.size]); }, { timeout: 15_000 }).toBe("resting");
  return (await propNow(sw, obj))!;
};

test("throw, settle and heal home, each through the authority; the page is untouched", async ({ context, serviceWorker, expectedLatencyMs }) => {
  test.setTimeout(90_000);
  const page = await context.newPage();
  const before = await playing(page, serviceWorker);
  const hole = await headingBox(page);
  const obj = await gameCall<string | null>(serviceWorker, TOASTER, "grabAt", await headingPoint(page));
  expect(obj).not.toBeNull();
  await expect.poll(async () => (await propNow(serviceWorker, obj!))?.phase).toBe("carried");

  await page.keyboard.press("KeyE"); // throw
  const phases = new Set<string>();
  await expect
    .poll(
      async () => {
        const p = (await propNow(serviceWorker, obj!))?.phase ?? "gone";
        phases.add(p);
        return p;
      },
      { timeout: 20_000, intervals: [50] },
    )
    .toBe("resting");
  expect([...phases].filter((p) => p !== "resting")).toContain("flying");
  if (expectedLatencyMs > 0) expect(phases.has("throwing") || phases.has("settling")).toBe(true);

  // Words it knocked loose on its way stay while he's on the page (L8). One that came to
  // rest in the heading's hole would hold the heal until it leaves (ruling 5): set any
  // such piece down well away, so the heal never depends on where the throw sent them.
  for (const p of (await status(serviceWorker)).props.props) {
    if (p.obj === obj || p.at === null || !overlaps(boxOf(p), hole)) continue;
    expect(await gameCall(serviceWorker, TOASTER, "placePropAt", { obj: p.obj, x: hole.x + hole.w + 400, y: hole.y - 200 })).toBe(true);
  }

  // Heals home after healAfter, through the authority, once its hole is clear.
  await expect.poll(async () => (await propNow(serviceWorker, obj!)) ?? null, { timeout: 40_000, intervals: [250] }).toBeNull();

  await toggleGame(serviceWorker, TOASTER); // dismiss
  await expect.poll(() => serialize(page)).toBe(before);
});

test("a prop with debris resting on it stays until the debris is gone, then heals; debris is never taken back for it", async ({ context, serviceWorker }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(120_000);
  const page = await context.newPage();
  const before = await playing(page, serviceWorker);
  // He stands in a paragraph and kicks until a word comes loose.
  const para = await paragraph(page);
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: para.x + 30, y: para.y + 90 - WIZARD.h });
  await expect.poll(async () => (await status(serviceWorker)).props.pieces.live, { timeout: 5000 }).toBeGreaterThan(10);
  for (let tries = 0; tries < 12 && (await status(serviceWorker)).props.pieces.freed === 0; tries++) {
    await page.keyboard.down("ArrowRight");
    await page.waitForTimeout(tries === 0 ? 30 : 60);
    await page.keyboard.up("ArrowRight");
    await page.waitForTimeout(150);
    await page.keyboard.press("KeyX");
    await page.waitForTimeout(400);
  }
  await expect.poll(async () => (await status(serviceWorker)).props.props.some((p) => p.kind === "word" && p.phase === "resting"), { timeout: 15_000 }).toBe(true);
  const piece = (await status(serviceWorker)).props.props.find((p) => p.kind === "word")!;

  // The heading, grabbed, dropped, then set down above the paragraph, clear of every hole.
  const obj = (await gameCall<string | null>(serviceWorker, TOASTER, "grabAt", await headingPoint(page)))!;
  expect(obj).not.toBeNull();
  await expect.poll(async () => (await propNow(serviceWorker, obj))?.phase).toBe("carried");
  await gameCall(serviceWorker, TOASTER, "dropCarried");
  await expect.poll(async () => (await propNow(serviceWorker, obj))?.phase).toBe("flying");
  await gameCall(serviceWorker, TOASTER, "placeWizard", { x: para.x + para.w - WIZARD.w - 10, y: para.y + 90 - WIZARD.h });
  await paragraph(page);
  expect(await gameCall(serviceWorker, TOASTER, "placePropAt", { obj, x: para.x + para.w / 2 - 150, y: para.y - 60 })).toBe(true);
  const prop = await restingAt(serviceWorker, obj);
  // The debris set down on it.
  expect(await gameCall(serviceWorker, TOASTER, "placePropAt", { obj: piece.obj, x: prop.at!.x, y: prop.at!.y - prop.size.h / 2 - piece.size.h / 2 - 2 })).toBe(true);
  const onTop = await restingAt(serviceWorker, piece.obj);
  const under = (await propNow(serviceWorker, obj))!;
  expect(onTop.at!.y < under.at!.y && Math.abs(onTop.at!.x - under.at!.x) < (onTop.size.w + under.size.w) / 2, JSON.stringify({ onTop: [onTop.at, onTop.size], under: [under.at, under.size] })).toBe(true);
  const s0 = await status(serviceWorker);
  expect(overlaps({ x: s0.wizard.x, y: s0.wizard.y, ...WIZARD }, boxOf(under))).toBe(false); // he isn't what holds it

  // Well past healAfter: the prop stays, and the debris isn't taken back to clear its way (L8: capacity only).
  await page.waitForTimeout((HEAL_AFTER_S + 3) * 1000);
  const held = await status(serviceWorker);
  expect(held.props.props.find((p) => p.obj === obj)?.phase).toBe("resting");
  expect(held.props.props.some((p) => p.obj === piece.obj)).toBe(true);
  expect(held.props.pieces.healed).toBe(0);

  // The obstruction clears: the prop heals home (ADR-023); the debris stays loose.
  expect(await gameCall(serviceWorker, TOASTER, "placePropAt", { obj: piece.obj, x: under.at!.x + 300, y: under.at!.y - 60 })).toBe(true);
  await expect.poll(async () => (await propNow(serviceWorker, obj)) ?? null, { timeout: 30_000, intervals: [250] }).toBeNull();
  expect((await status(serviceWorker)).props.props.some((p) => p.obj === piece.obj)).toBe(true);

  await toggleGame(serviceWorker, TOASTER); // dismiss restores everything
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
