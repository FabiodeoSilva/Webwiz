// Plan D (ADR-021, decisions 3, 4 and 10; ADR-024, decision 2): up to 10 targets in
// reach, nearest first; one selected target named in the HUD; Tab cycles; Q opens the
// inspect card, announced in the live region. On Toaster: a heading, an image, a link
// and a table (the infobox, Toaster's one content table). The page is never changed.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, serialize, test, toggleGame } from "./fixtures";

const TOASTER = articleUrl("Toaster");

type Wanted = { tag: string; kind: string; selector: string };
const WANTED: Wanted[] = [
  { tag: "h2", kind: "heading", selector: ".mw-parser-output h2" },
  { tag: "img", kind: "image", selector: ".mw-parser-output figure img" },
  { tag: "a", kind: "link", selector: ".mw-parser-output p a[href^='/wiki/']" },
  { tag: "table", kind: "infobox", selector: ".mw-parser-output table.infobox" },
];

/** A document point above the left end of the element's first box, scrolled into view: visible surfaces end where the text does. */
const near = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    const el = [...document.querySelectorAll(sel)].find((e) => e.getClientRects().length > 0)!;
    el.scrollIntoView({ block: "center" });
    const b = el.getClientRects()[0]!;
    return { x: b.left + scrollX + 4, y: b.top + scrollY - 50 };
  }, selector);

const status = async (sw: Worker) => (await gameStatus(sw, TOASTER))!;

test("targets, Tab and the inspect card on a heading, an image, a link and a table", async ({ context, serviceWorker, expectedLatencyMs }, info) => {
  test.skip(expectedLatencyMs > 0, "targeting doesn't go through the authority");
  test.skip(info.project.name === "timing");
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(TOASTER);
  const before = await serialize(page);
  await toggleGame(serviceWorker, TOASTER);
  await expect.poll(async () => (await gameStatus(serviceWorker, TOASTER))?.wizard.ground, { timeout: 10_000 }).toBe("platform");

  for (const want of WANTED) {
    await gameCall(serviceWorker, TOASTER, "placeWizard", await near(page, want.selector));
    // Let it land first: with visible surfaces it may fall past several lines, and what's in reach moves with it.
    await expect.poll(async () => (await status(serviceWorker)).wizard.onGround, { timeout: 5000 }).toBe(true);
    await expect.poll(async () => (await status(serviceWorker)).targeting.targets.some((h) => h.tag === want.tag && h.kind === want.kind), { message: `a ${want.kind} in reach` }).toBe(true);
    const s = await status(serviceWorker);
    expect(s.targeting.targets.length).toBeLessThanOrEqual(10);
    // Tab until the wanted target is selected (the targets are nearest first; Tab walks them).
    for (let i = 0; i < 10 && !((await status(serviceWorker)).targeting.selected?.tag === want.tag && (await status(serviceWorker)).targeting.selected?.kind === want.kind); i++) {
      const at = (await status(serviceWorker)).targeting.selected?.name;
      await page.keyboard.press("Tab");
      await expect.poll(async () => (await status(serviceWorker)).targeting.selected?.name !== at || (await status(serviceWorker)).targeting.targets.length < 2).toBe(true);
    }
    const sel = (await status(serviceWorker)).targeting.selected!;
    expect(sel, `${want.kind} selected`).toMatchObject({ tag: want.tag, kind: want.kind });
    expect(sel.name.length).toBeGreaterThan(0);

    await page.keyboard.press("KeyQ");
    await expect.poll(async () => (await status(serviceWorker)).targeting.card?.tag).toBe(`<${want.tag}>`);
    const card = (await status(serviceWorker)).targeting.card!;
    expect(card.line.length, "an inspect line from the locale").toBeGreaterThan(10);
    expect(card.properties.map(([k]) => k)).toEqual(["display", "font-family", "font-size", "color"]);
    expect((await status(serviceWorker)).targeting.announced).toBe(`<${want.tag}>. ${card.line}`);
    // The live region is in the accessibility tree (our screen layer's closed shadow root included).
    const cdp = await context.newCDPSession(page);
    type AXNode = { nodeId: string; childIds?: string[]; role?: { value?: string }; name?: { value?: string } };
    const { nodes } = (await cdp.send("Accessibility.getFullAXTree")) as { nodes: AXNode[] };
    const byId = new Map(nodes.map((n) => [n.nodeId, n]));
    // A status region's text is in its descendants (its own name isn't computed from content).
    const textOf = (n: AXNode): string => [n.name?.value ?? "", ...(n.childIds ?? []).map((id) => (byId.get(id) ? textOf(byId.get(id)!) : ""))].join(" ");
    const live = nodes.filter((n) => n.role?.value === "status").map(textOf);
    await cdp.detach();
    expect(live.some((name) => name.includes(card.line)), `live region announces ${want.tag}: ${JSON.stringify(live)}`).toBe(true);
    await page.keyboard.press("KeyQ"); // closes the card
    await expect.poll(async () => (await status(serviceWorker)).targeting.card).toBeNull();
  }

  const s = await status(serviceWorker);
  expect(s.layer.maxElements).toBeLessThanOrEqual(100);
  await toggleGame(serviceWorker, TOASTER);
  expect(await serialize(page)).toBe(before);
});
