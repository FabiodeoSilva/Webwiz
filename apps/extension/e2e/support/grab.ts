// Helpers for the grab and latency specs.
import type { Page } from "@playwright/test";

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
