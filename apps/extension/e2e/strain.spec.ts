// P2 B3 in the player build (owner, 2026-12-24): on a real article, a heading too heavy to
// lift strains while E is held, doesn't move, the strain fades within 300 ms of letting go,
// and a dismiss restores the page byte for byte.
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame, WIZARD } from "./fixtures";

const URL = articleUrl("Toaster");
type Status = { strain: { id: string; level: number }[]; targeting: { selected: { name: string } | null } };

test("B3: a heading too heavy to lift strains on a real article, doesn't move, and the strain fades when E is let go", async ({ context, serviceWorker: sw }, info) => {
  test.skip(info.project.name === "timing");
  test.setTimeout(90_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(URL);
  // A test-owned heading, heavy at heading density (1.2 kg per 1,024 px²; over 96 kg is about 82,000 px²).
  const id = await page.evaluate(() => {
    const h = document.querySelector<HTMLElement>(".mw-parser-output h2")!;
    h.id = "strain-heading";
    h.textContent = "STONEWORK";
    h.style.fontSize = "220px";
    h.style.lineHeight = "250px";
    h.style.margin = "0";
    h.scrollIntoView({ block: "center", behavior: "instant" });
    return h.id;
  });
  const before = { dom: await serialize(page), looks: await pageLooks(page) };
  const heading = page.locator(`#${id}`);
  const box = (await heading.boundingBox())!;
  // The word's own box is what E would lift: measure it, not the heading's block.
  const area = await heading.evaluate((h) => { const r = document.createRange(); r.selectNodeContents(h); const b = r.getBoundingClientRect(); return b.width * b.height; });
  expect(area).toBeGreaterThan(82_000);
  await toggleGame(sw, URL);
  await expect.poll(async () => (await gameStatus(sw, URL))?.wizard.ground, { timeout: 20_000 }).toBe("platform");
  const top = await page.evaluate((i) => document.getElementById(i)!.getBoundingClientRect().top + scrollY, id);
  // On the heading, near its left end: the heading is the target in reach.
  await gameCall(sw, URL, "placeWizard", { x: box.x + 10, y: top - WIZARD.h - 2 });
  const status = async () => (await gameStatus(sw, URL)) as unknown as Status;
  await expect.poll(async () => (await status()).targeting.selected, { timeout: 5000 }).not.toBeNull();
  // T cycles the targets in reach (nearest first) until the heading is selected.
  for (let i = 0; i < 12 && !/STONE/.test((await status()).targeting.selected?.name ?? ""); i++) { await page.keyboard.press("t"); await page.waitForTimeout(80); }
  expect((await status()).targeting.selected?.name).toMatch(/STONE/);
  // In page coordinates: the camera may scroll the view.
  const onPage = () => heading.evaluate((h) => { const r = h.getBoundingClientRect(); return { x: r.left + scrollX, y: r.top + scrollY, w: r.width, h: r.height }; });
  const at = await onPage();
  await page.keyboard.down("e");
  await expect.poll(async () => (await status()).strain.find((s) => s.id === "lift")?.level ?? 0).toBe(1);
  await page.waitForTimeout(400);
  expect((await status()).strain.map((s) => s.id)).toEqual(["lift"]); // still straining while held
  await page.keyboard.up("e");
  const released = Date.now();
  await expect.poll(async () => (await status()).strain.length, { intervals: [20], timeout: 1000 }).toBe(0);
  expect(Date.now() - released).toBeLessThan(300 + 150); // + the round trips through the worker
  expect(await onPage()).toEqual(at); // it didn't move
  await toggleGame(sw, URL);
  await expect.poll(() => gameStatus(sw, URL)).toBeNull();
  expect(await serialize(page)).toBe(before.dom);
  expect(await pageLooks(page)).toBe(before.looks);
});
