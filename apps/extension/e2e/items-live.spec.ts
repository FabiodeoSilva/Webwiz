// Where items live (M2 S3), the M2 exit run's first version: one item carried
// through 10 articles by their links (Toaster and the home-appliance pages it links
// to), put down on the fifth, where it has no home, and left there. It rests on that
// page until the wizard leaves, then it's back in the bag: never lost, never twice.
// Back on its own page, the bagged item's hole stays closed. At 0 ms and, in the
// latency core, 250 ms.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame, workerState } from "./fixtures";
import { headingPoint } from "./support/grab";

/** Each page links to the next (their shared navbox, or the text). */
const WALK = ["Toaster", "Kettle", "Coffeemaker", "Blender_(appliance)", "Juicer", "Food_processor", "Deep_fryer", "Bread_machine", "Waffle_iron", "Rice_cooker"] as const;
const PUT_DOWN_ON = 4; // the fifth article
const WIZARD = { w: 18, h: 44 };

const status = async (sw: Worker, url: string) => (await gameStatus(sw, url))!;

/** Stand the wizard over the first visible link to `title`, press F, and wait for the game there. */
const follow = async (page: Page, sw: Worker, from: string, title: string) => {
  const at = await page.evaluate((href) => {
    // In the prose first, where links have room around them; the navbox's are packed tight.
    const all = [...document.querySelectorAll(`.mw-parser-output a[href="${href}"]`)].filter((el) => el.getClientRects().length > 0);
    const a = all.find((el) => el.closest("p") && !el.closest(".navbox")) ?? all.find((el) => !el.closest(".navbox")) ?? all[0];
    if (!a) return null;
    a.scrollIntoView({ block: "center" });
    const r = document.createRange();
    r.selectNodeContents(a);
    const b = r.getClientRects()[0]!;
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
  }, `/wiki/${title}`);
  expect(at, `a visible link from ${from} to ${title}`).not.toBeNull();
  expect(await gameCall(sw, articleUrl(from), "placeWizard", { x: at!.x - WIZARD.w / 2, y: at!.y - WIZARD.h / 2 })).toBe(true);
  await page.keyboard.press("KeyF");
  const to = articleUrl(title);
  await page.waitForURL(to, { timeout: 20_000 });
  await expect.poll(async () => (await gameStatus(sw, to))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
};

const copies = (items: { id: string }[], id: string) => items.filter((i) => i.id === id).length;

test("one item through 10 articles, put down on the fifth: back in the bag once the wizard leaves; never lost, never twice", async ({ context, serviceWorker: sw, expectedLatencyMs }) => {
  test.setTimeout(240_000 + expectedLatencyMs * 400);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  const first = articleUrl(WALK[0]);
  await page.goto(first);
  await toggleGame(sw, first);
  await expect.poll(async () => (await gameStatus(sw, first))?.wizard.ground, { timeout: 20_000 }).toBe("platform");

  // A heading lifted on Toaster: its own page.
  expect(await gameCall(sw, first, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await status(sw, first)).props.props[0]?.phase, { timeout: 15_000 }).toBe("carried");
  const itemId = (await status(sw, first)).props.props[0]!.item;
  await expect.poll(async () => (await workerState(sw)).held?.id, { timeout: 15_000 }).toBe(itemId);

  for (let i = 1; i < WALK.length; i++) {
    const title = WALK[i]!;
    await follow(page, sw, WALK[i - 1]!, title);
    const url = articleUrl(title);
    const store = await workerState(sw);
    expect(copies(store.inventory.items, itemId), `one copy in the Store on ${title}`).toBe(1);
    expect(store.inventory.items.some((it) => it.resting), "nothing rests anywhere but the page in play").toBe(false);
    if (i <= PUT_DOWN_ON) {
      // Carried in: the same item, in hand, with no home here.
      await expect.poll(async () => (await status(sw, url)).props.props.find((p) => p.item === itemId)?.phase, { timeout: 15_000 }).toBe("carried");
      expect((await status(sw, url)).props.props.find((p) => p.item === itemId)).toMatchObject({ from: "link", home: false });
      expect(store.held?.id).toBe(itemId);
    } else {
      // Left behind: in the bag, not in hand, not on this page.
      expect(store.held).toBeNull();
      expect(store.inventory.items.find((it) => it.id === itemId)).toMatchObject({ held: false });
      expect((await status(sw, url)).props.props.some((p) => p.item === itemId)).toBe(false);
    }
    if (i === PUT_DOWN_ON) {
      // R puts it down here: it rests on this page, out of hand, not in the bag.
      await page.keyboard.press("KeyR");
      await expect.poll(async () => (await workerState(sw)).inventory.items.find((it) => it.id === itemId)?.resting ?? false, { timeout: 15_000 }).toBe(true);
      await expect.poll(async () => (await status(sw, url)).props.props.find((p) => p.item === itemId)?.phase, { timeout: 15_000 }).toBe("resting");
      const there = await workerState(sw);
      expect(there.held).toBeNull();
      expect(copies(there.inventory.items, itemId)).toBe(1);
      // The bag doesn't show it while it's on the page.
      await page.keyboard.press("KeyI");
      await expect.poll(async () => (await status(sw, url)).bag.state, { timeout: 15_000 }).toBe("open");
      expect((await status(sw, url)).bag.shown).not.toContain(itemId);
      await page.keyboard.press("Escape");
      await expect.poll(async () => (await status(sw, url)).bag.state).toBe("closed");
    }
  }

  // At the tenth: the bag holds it, once.
  const last = articleUrl(WALK.at(-1)!);
  await page.keyboard.press("KeyI");
  await expect.poll(async () => (await status(sw, last)).bag.state, { timeout: 15_000 }).toBe("open");
  expect((await status(sw, last)).bag.shown.filter((id) => id === itemId)).toHaveLength(1);
  await page.keyboard.press("Escape");

  // Back on its own page, the bagged item's hole stays closed.
  await page.goto(first); // the relay brings the game along
  await expect.poll(async () => (await gameStatus(sw, first))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  const home = await status(sw, first);
  expect(home.props.holes.open).toBe(0);
  expect(home.props.props.some((p) => p.item === itemId)).toBe(false);
  const end = await workerState(sw);
  expect(copies(end.inventory.items, itemId)).toBe(1);
  expect(end.inventory.items.find((it) => it.id === itemId)).toMatchObject({ held: false });
  expect(end.inventory.items.find((it) => it.id === itemId)?.resting).toBeUndefined();
});

test("thrown on a page it has no home on, the same: it rests there, and a reload brings it back to the bag", async ({ context, serviceWorker: sw }) => {
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  const toaster = articleUrl("Toaster");
  const kettle = articleUrl("Kettle");
  await page.goto(toaster);
  await toggleGame(sw, toaster);
  await expect.poll(async () => (await gameStatus(sw, toaster))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  expect(await gameCall(sw, toaster, "grabAt", await headingPoint(page))).not.toBeNull();
  await expect.poll(async () => (await status(sw, toaster)).props.props[0]?.phase, { timeout: 15_000 }).toBe("carried");
  const itemId = (await status(sw, toaster)).props.props[0]!.item;
  await follow(page, sw, "Toaster", "Kettle");
  await expect.poll(async () => (await status(sw, kettle)).props.props.find((p) => p.item === itemId)?.phase, { timeout: 15_000 }).toBe("carried");

  await page.keyboard.press("KeyE"); // thrown, forward
  await expect.poll(async () => (await workerState(sw)).inventory.items.find((it) => it.id === itemId)?.resting ?? false, { timeout: 15_000 }).toBe(true);
  await expect.poll(async () => (await status(sw, kettle)).props.props.find((p) => p.item === itemId)?.phase, { timeout: 15_000 }).toMatch(/flying|settling|resting/);

  await page.reload(); // leaving the page: the relay brings the game back, the item doesn't
  await expect.poll(async () => (await gameStatus(sw, kettle))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  const after = await workerState(sw);
  expect(after.held).toBeNull();
  expect(after.inventory.items.filter((it) => it.id === itemId)).toHaveLength(1);
  expect(after.inventory.items.find((it) => it.id === itemId)?.resting).toBeUndefined();
  expect((await status(sw, kettle)).props.props.some((p) => p.item === itemId)).toBe(false);
});
