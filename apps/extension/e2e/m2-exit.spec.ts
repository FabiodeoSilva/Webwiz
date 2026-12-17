// The M2 exit run (extension doc, Section 16, M2 row; plan X): items through 10
// articles by their links, one held and one in the bag, at 0 ms and, in the latency
// core, 250 ms. On Toaster a heading goes into the bag and a second heading is
// carried; on the sixth article the two swap (the carried one into the bag, the
// bagged one into the hand); the walk ends holding the first. At every article the
// Store holds exactly the two items, each once, in hand or in the bag as expected,
// and the page in play shows the held one carried in. Nothing is lost or duplicated.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame, workerState, WIZARD } from "./fixtures";

/** Each page links to the next (their shared navbox, or the text): the walk of M2 S3. */
const WALK = ["Toaster", "Kettle", "Coffeemaker", "Blender_(appliance)", "Juicer", "Food_processor", "Deep_fryer", "Bread_machine", "Waffle_iron", "Rice_cooker"] as const;
const SWAP_ON = 5; // the sixth article

const status = async (sw: Worker, url: string) => (await gameStatus(sw, url))!;

/** The middle of the nth second-level heading's text, in document px, scrolled into view. */
const headingPoint = (page: Page, n: number) =>
  page.evaluate((n) => {
    const h = document.querySelectorAll(".mw-parser-output h2")[n]!;
    dispatchEvent(new WheelEvent("wheel")); // the player's scroll: the camera lets go
    h.scrollIntoView({ block: "center" });
    const r = document.createRange();
    r.selectNodeContents(h);
    const b = r.getClientRects()[0]!;
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
  }, n);

/** Stand the wizard over the first visible link to `title`, press F, and wait for the game there. */
const follow = async (page: Page, sw: Worker, from: string, title: string) => {
  const at = await page.evaluate((href) => {
    const all = [...document.querySelectorAll(`.mw-parser-output a[href="${href}"]`)].filter((el) => el.getClientRects().length > 0);
    const a = all.find((el) => el.closest("p") && !el.closest(".navbox")) ?? all.find((el) => !el.closest(".navbox")) ?? all[0];
    if (!a) return null;
    dispatchEvent(new WheelEvent("wheel")); // the player's scroll: the camera lets go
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

/** Lift the nth heading on the page in play; its item id once the Store holds it in hand. */
const lift = async (page: Page, sw: Worker, url: string, n: number) => {
  const before = new Set((await status(sw, url)).props.props.map((p) => p.item));
  expect(await gameCall(sw, url, "grabAt", await headingPoint(page, n))).not.toBeNull();
  await expect.poll(async () => (await status(sw, url)).props.props.find((p) => !before.has(p.item))?.phase, { timeout: 15_000 }).toBe("carried");
  const id = (await status(sw, url)).props.props.find((p) => !before.has(p.item))!.item;
  await expect.poll(async () => (await workerState(sw)).held?.id, { timeout: 15_000 }).toBe(id);
  return id;
};

/** I with an item in hand: into the bag, out of the page. */
const stow = async (page: Page, sw: Worker, url: string, id: string) => {
  await page.keyboard.press("KeyI");
  await expect.poll(async () => (await workerState(sw)).held, { timeout: 15_000 }).toBeNull();
  await expect.poll(async () => (await status(sw, url)).props.props.some((p) => p.item === id), { timeout: 15_000 }).toBe(false);
};

/** I with empty hands opens the bag; the arrows reach `id`'s cell; Enter takes it in hand. */
const takeOut = async (page: Page, sw: Worker, url: string, id: string) => {
  await page.keyboard.press("KeyI");
  await expect.poll(async () => (await status(sw, url)).bag.state, { timeout: 15_000 }).toBe("open");
  const index = (await status(sw, url)).bag.shown.indexOf(id);
  expect(index, "the bag shows it").toBeGreaterThanOrEqual(0);
  for (let i = 0; i < index; i++) await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await workerState(sw)).held?.id, { timeout: 15_000 }).toBe(id);
  await expect.poll(async () => (await status(sw, url)).props.props.find((p) => p.item === id)?.phase, { timeout: 15_000 }).toBe("carried");
};

/** The Store holds exactly these two items, each once: `held` in hand, `bagged` in the bag, nothing resting. */
const exactly = async (sw: Worker, where: string, held: string, bagged: string) => {
  const store = await workerState(sw);
  expect(store.inventory.items.map((i) => i.id).sort(), `the Store on ${where}`).toEqual([held, bagged].sort());
  expect(store.held?.id, `in hand on ${where}`).toBe(held);
  expect(store.inventory.items.find((i) => i.id === bagged), `in the bag on ${where}`).toMatchObject({ held: false });
  expect(store.inventory.items.some((i) => i.resting), `nothing rests on ${where}`).toBe(false);
};

test("the M2 exit run: a held and a bagged item through 10 articles, swapped on the sixth; never lost, never twice", async ({ context, serviceWorker: sw, expectedLatencyMs }) => {
  test.setTimeout(240_000 + expectedLatencyMs * 400);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  const first = articleUrl(WALK[0]);
  await page.goto(first);
  await toggleGame(sw, first);
  await expect.poll(async () => (await gameStatus(sw, first))?.wizard.ground, { timeout: 20_000 }).toBe("platform");

  // Toaster: the first heading into the bag, the second in hand.
  const bagged = await lift(page, sw, first, 0);
  await stow(page, sw, first, bagged);
  const held = await lift(page, sw, first, 1);
  expect(held).not.toBe(bagged);
  await exactly(sw, WALK[0], held, bagged);

  let hand = held;
  let bag = bagged;
  for (let i = 1; i < WALK.length; i++) {
    const title = WALK[i]!;
    await follow(page, sw, WALK[i - 1]!, title);
    const url = articleUrl(title);
    // Carried in: the item in hand, with no home here; the bagged one isn't on the page.
    await expect.poll(async () => (await status(sw, url)).props.props.find((p) => p.item === hand)?.phase, { timeout: 15_000 }).toBe("carried");
    expect((await status(sw, url)).props.props.find((p) => p.item === hand)).toMatchObject({ from: "link", home: false });
    expect((await status(sw, url)).props.props.some((p) => p.item === bag)).toBe(false);
    await exactly(sw, title, hand, bag);
    if (i === SWAP_ON) {
      await stow(page, sw, url, hand);
      await takeOut(page, sw, url, bag);
      [hand, bag] = [bag, hand];
      await exactly(sw, `${title}, after the swap`, hand, bag);
    }
  }
  expect(hand, "the walk ends holding the first heading").toBe(bagged);

  // At the tenth, the bag shows the other one, once.
  const last = articleUrl(WALK.at(-1)!);
  await stow(page, sw, last, hand);
  await page.keyboard.press("KeyI");
  await expect.poll(async () => (await status(sw, last)).bag.state, { timeout: 15_000 }).toBe("open");
  expect((await status(sw, last)).bag.shown.sort()).toEqual([held, bagged].sort());
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await status(sw, last)).bag.state).toBe("closed");
  const end = await workerState(sw);
  expect(end.held).toBeNull();
  expect(end.inventory.items.map((i) => i.id).sort()).toEqual([held, bagged].sort());
});
