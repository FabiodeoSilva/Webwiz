// The whole page is playable (ADR-024, decision 6). Once the game is playable the
// rest of the body around the article is scanned too, and anything visible there can
// be grabbed and thrown: on Kettle, a footer link, a sidebar link, a section's "edit"
// link and a tab. Grabbing isn't a page action (following a link still is). After the
// dismiss the page is byte-identical, its looks back: the restore gate, with holes
// outside the article.
import type { Page, Worker } from "@playwright/test";
import { articleUrl, expect, gameCall, gameStatus, pageLooks, serialize, test, toggleGame } from "./fixtures";

const KETTLE = articleUrl("Kettle");
const OUTSIDE = [
  { name: "a footer link", selector: "#footer-places a, #footer a" },
  { name: "a sidebar link", selector: "#mw-panel a, #vector-main-menu a, #vector-toc a, .vector-toc a" },
  { name: "an edit link", selector: ".mw-editsection a, #ca-edit a" },
  { name: "a tab", selector: "#ca-talk a, #ca-history a, #p-views a" },
];

const status = async (sw: Worker) => (await gameStatus(sw, KETTLE))!;

/** The middle of the first letters of the first visible match, in document px, scrolled into view; null if none shows. */
const linkPoint = (page: Page, selector: string) =>
  page.evaluate((sel) => {
    for (const a of document.querySelectorAll(sel)) {
      if (a.closest(".mw-parser-output")) continue;
      const walker = document.createTreeWalker(a, NodeFilter.SHOW_TEXT);
      let text: Text | null = null;
      for (let n = walker.nextNode(); n; n = walker.nextNode()) {
        if (/\p{L}{3}/u.test((n as Text).data)) {
          text = n as Text;
          break;
        }
      }
      if (!text) continue;
      dispatchEvent(new WheelEvent("wheel")); // the player's scroll: the camera lets go
      a.scrollIntoView({ block: "center" });
      const r = document.createRange();
      const start = text.data.search(/\p{L}/u);
      r.setStart(text, start);
      r.setEnd(text, start + 2);
      const b = r.getClientRects()[0];
      if (!b || b.width === 0) continue;
      const hit = document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2);
      if (hit !== a && !a.contains(hit)) continue;
      return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
    }
    return null;
  }, selector);

test("a footer link, a sidebar link, an edit link and a tab: grabbed, thrown, and the page restored", async ({ context, serviceWorker }) => {
  test.setTimeout(120_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(KETTLE);
  const before = await serialize(page);
  const looks = await pageLooks(page);
  await toggleGame(serviceWorker, KETTLE);
  await expect.poll(async () => (await gameStatus(serviceWorker, KETTLE))?.playing, { timeout: 15_000 }).toBe(true);
  // The rest of the page joins after playable.
  await expect.poll(async () => (await status(serviceWorker)).scan.restStarted, { timeout: 30_000 }).toBe(true);

  let thrown = 0;
  for (const { name, selector } of OUTSIDE) {
    const at = await linkPoint(page, selector);
    expect(at, `${name} shows on Kettle`).not.toBeNull();
    expect(await gameCall(serviceWorker, KETTLE, "grabAt", at), name).not.toBeNull();
    await expect.poll(async () => (await status(serviceWorker)).props.props.find((p) => p.phase === "carried")?.kind, { timeout: 15_000 }).toBe("link");
    const carried = (await status(serviceWorker)).props.props.find((p) => p.phase === "carried")!;
    expect(carried.from).toBe("page");
    await gameCall(serviceWorker, KETTLE, "dropCarried");
    // Released (the drop is a request too): neither carried nor still in the air.
    await expect.poll(async () => {
      const phase = (await status(serviceWorker)).props.props.find((p) => p.obj === carried.obj)?.phase;
      return phase !== "carried" && phase !== "throwing";
    }, { timeout: 15_000 }).toBe(true);
    thrown++;
  }
  expect(thrown).toBe(OUTSIDE.length);
  expect((await status(serviceWorker)).props.holes.open).toBe(OUTSIDE.length);
  expect(page.url()).toBe(KETTLE); // grabbing follows nothing

  await toggleGame(serviceWorker, KETTLE);
  expect(await gameStatus(serviceWorker, KETTLE)).toBeNull();
  expect(await serialize(page)).toBe(before);
  expect(await pageLooks(page)).toBe(looks);
});
