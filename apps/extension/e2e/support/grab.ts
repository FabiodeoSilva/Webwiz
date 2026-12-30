// Helpers for the grab and latency specs.
import { expect, type Page } from "@playwright/test";

/** The middle of the first second-level heading's text, in document px, scrolled into view. */
export const headingPoint = (page: Page) =>
  page.evaluate(() => {
    const h = document.querySelector(".mw-parser-output h2")!;
    h.scrollIntoView({ block: "center" });
    const r = document.createRange();
    r.selectNodeContents(h);
    const b = r.getClientRects()[0]!;
    return { x: b.left + b.width / 2 + scrollX, y: b.top + b.height / 2 + scrollY };
  });

/** The first second-level heading's text box (its first line), in document px, scrolled into view: where its hole opens. */
export const headingBox = (page: Page) =>
  page.evaluate(() => {
    const h = document.querySelector(".mw-parser-output h2")!;
    h.scrollIntoView({ block: "center" });
    const r = document.createRange();
    r.selectNodeContents(h);
    const b = r.getClientRects()[0]!;
    return { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height };
  });

/**
 * Wait until a document point is on screen and hit-tests to the page. grabAt finds
 * its target with a hit test (liftableAt), so a point off screen grabs nothing; after
 * placeWizard the camera eases after him, and on a slow runner it can still be away
 * from the point when the grab is asked for (element-budget's heading grab).
 */
export const whenOnScreen = (page: Page, p: { x: number; y: number }) =>
  expect
    .poll(
      () =>
        page.evaluate(({ x, y }) => {
          const vx = x - scrollX;
          const vy = y - scrollY;
          return vx >= 0 && vy >= 0 && vx < innerWidth && vy < innerHeight && document.elementsFromPoint(vx, vy).length > 0;
        }, p),
      { message: `(${Math.round(p.x)}, ${Math.round(p.y)}) on screen`, timeout: 15_000 },
    )
    .toBe(true);
