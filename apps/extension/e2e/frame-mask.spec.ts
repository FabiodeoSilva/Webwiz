// Browser pixel check of the actual border-image implementation, distinct
// from the DOM-free PNG/geometry and gameplay publication unit tests.
import { test, expect } from "@playwright/test";
import { frameMaskUrl } from "../lib/frame-mask";

test("nine-slice mask preserves the remaining frame sides and exact corners", async ({ page }) => {
  await page.setViewportSize({ width: 200, height: 160 });
  await page.setContent(`<style>body { margin:0; background:white; } #frame {
    position:absolute; left:20px; top:20px; width:100px; height:80px;
    box-sizing:border-box; border:8px solid rgb(20,80,100); padding:8px;
    background:white; color:black; } </style><div id="frame">Text</div>`);
  const original = await page.locator("#frame").evaluate((e) => ({ html: new XMLSerializer().serializeToString(e), rect: e.getBoundingClientRect().toJSON() }));
  const points = [{ x: 23, y: 23 }, { x: 48, y: 23 }, { x: 23, y: 60 }, { x: 116, y: 60 }, { x: 48, y: 96 }];
  const ink = [20, 80, 100, 255], blank = [255, 255, 255, 255];
  for (const sides of [["left"], ["top"], ["top", "left"], ["bottom", "right"]] as const) {
    const url = frameMaskUrl("rgb(20, 80, 100)", sides);
    await page.evaluate(async (url) => {
      const image = new Image();
      image.src = url;
      await image.decode();
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(`#frame { border-image-source: url("${url}"); border-image-slice: 1; border-image-width: 1; border-image-outset: 0; border-image-repeat: stretch; }`);
      document.adoptedStyleSheets = [sheet];
      await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
    }, url);
    const shot = (await page.screenshot({ scale: "css" })).toString("base64");
    const pixels = await page.evaluate(async ({ shot, points }) => {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.naturalWidth; canvas.height = image.naturalHeight;
      const ctx = canvas.getContext("2d")!;
      ctx.drawImage(image, 0, 0);
      return points.map(({ x, y }) => [...ctx.getImageData(x, y, 1, 1).data]);
    }, { shot, points });
    const removed = new Set<string>(sides);
    expect(pixels).toEqual(["top", "top", "left", "right", "bottom"].map((side) => removed.has(side) ? blank : ink));
    expect(await page.locator("#frame").evaluate((e) => ({ html: new XMLSerializer().serializeToString(e), rect: e.getBoundingClientRect().toJSON() }))).toEqual(original);
  }
  await page.evaluate(() => { document.adoptedStyleSheets = []; });
  expect(await page.locator("#frame").evaluate((e) => ({ html: new XMLSerializer().serializeToString(e), rect: e.getBoundingClientRect().toJSON() }))).toEqual(original);
});
