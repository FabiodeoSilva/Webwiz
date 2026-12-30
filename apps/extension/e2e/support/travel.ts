// Link travel by F, without racing the fall. placeWizard alone drops the wizard in
// the air; on a slow runner he fell a line or two before F was handled and took
// another link there, to a page with no fixture (a 404 on navigation, the walks'
// flake). So he's placed with hold, which keeps him over the link, the game is asked
// which link F would take from there, and F is pressed only when it's the one asked
// for. Held, the choice can't change before F is handled.
import type { Page, Worker } from "@playwright/test";
import { expect, gameCall, WIZARD } from "../fixtures";

type Spot = { x: number; y: number };

/**
 * Where to hold him (his box's top left, document px) over each visible link to
 * `href`, the prose first: his hands (0.4 of his height down) on the line's middle,
 * at three points along it; one spot from each line in turn.
 */
const spotsFor = (page: Page, href: string, box: { w: number; h: number }): Promise<Spot[]> =>
  page.evaluate(({ href, box }) => {
    const all = [...document.querySelectorAll(`.mw-parser-output a[href="${href}"]`)].filter((el) => el.getClientRects().length > 0);
    const rank = (el: Element) => (el.closest("p") && !el.closest(".navbox") ? 0 : el.closest(".navbox") ? 2 : 1);
    const lines: Spot[][] = [];
    const range = document.createRange();
    for (const a of all.sort((p, q) => rank(p) - rank(q))) {
      range.selectNodeContents(a);
      for (const b of [...range.getClientRects()].filter((r) => r.width > 0))
        lines.push([0.5, 0.25, 0.75].map((t) => ({ x: b.left + b.width * t - box.w / 2 + scrollX, y: b.top + b.height / 2 - box.h * 0.4 + scrollY })));
    }
    const out: Spot[] = [];
    for (let i = 0; i < 3; i++) for (const l of lines) out.push(l[i]!);
    return out;
  }, { href, box });

/** Hold the wizard where F takes the link to `title` on the page at `from`, and press F. */
export const travelBy = async (page: Page, sw: Worker, from: string, title: string): Promise<void> => {
  const href = `/wiki/${title}`;
  const first = await spotsFor(page, href, WIZARD);
  expect(first.length, `a visible link from ${from} to ${title}`).toBeGreaterThan(0);
  const tried: string[] = [];
  for (let i = 0; i < first.length; i++) {
    await page.evaluate((y) => window.scrollTo({ top: Math.max(0, y - innerHeight / 2), behavior: "instant" }), first[i]!.y);
    // Measured again after the scroll and a frame: the page may have reflowed since the first
    // measure (on CI, every spot on Kettle's Coffeemaker line aimed at its neighbour).
    await page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const at = (await spotsFor(page, href, WIZARD))[i] ?? first[i]!;
    expect(await gameCall(sw, from, "placeWizard", { ...at, hold: true })).toBe(true);
    // F follows only a link on screen (R5), checked again when the kick lands: wait until it's
    // aimed at and the camera has come to rest, or the camera, still easing, can carry the link
    // off the screen's edge during the kick (seen under load, a link 10 px above the bottom).
    const scrollTop = () => page.evaluate(() => Math.round(window.scrollY));
    let aimed = await gameCall<string | null>(sw, from, "interactPath");
    let y = await scrollTop(), steady = 0;
    for (const until = Date.now() + 5_000; (aimed !== href || steady < 3) && Date.now() < until;) {
      await page.waitForTimeout(100);
      aimed = await gameCall<string | null>(sw, from, "interactPath");
      const now = await scrollTop();
      steady = now === y ? steady + 1 : 0;
      y = now;
    }
    tried.push(`(${Math.round(at.x)},${Math.round(at.y)}) → ${aimed ?? "nothing"}`);
    if (aimed === href) {
      await page.keyboard.press("KeyF");
      return;
    }
  }
  throw new Error(`no place on ${from} where F takes the link to ${title} (tried: ${tried.join("; ")})`);
};
