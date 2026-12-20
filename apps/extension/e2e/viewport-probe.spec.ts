// ADR-019, amendment 3: the camera reads the viewport and scrolls in a ResizeObserver
// callback, from a sentinel toggled only in the frame callback. Toggling it inside the
// observer's callback would loop the observer, and the browser reports that to the
// page's window as "ResizeObserver loop …". None may ever reach it: through running,
// jumping, the page scrolled by the wheel and by a script, and the window resized.
import { articleUrl, expect, gameStatus, test, toggleGame } from "./fixtures";

const PAGE = articleUrl("Toaster");

test("no ResizeObserver loop error ever reaches the page's window while playing", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  const seen: string[] = [];
  page.on("pageerror", (e) => seen.push(`pageerror: ${e.message}`));
  page.on("console", (m) => {
    if (m.type() === "error") seen.push(`console: ${m.text()}`);
  });
  await page.addInitScript(() => {
    const w = window as unknown as { __roErrors: string[] };
    w.__roErrors = [];
    window.addEventListener("error", (e) => w.__roErrors.push(String(e.message)), true);
  });
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(PAGE);
  await toggleGame(serviceWorker, PAGE);
  await expect.poll(async () => (await gameStatus(serviceWorker, PAGE))?.playing, { timeout: 15_000 }).toBe(true);

  const scrollBefore = await page.evaluate(() => scrollY);
  for (let round = 0; round < 6; round++) {
    const key = round % 2 === 0 ? "ArrowRight" : "ArrowLeft";
    await page.keyboard.down(key);
    await page.keyboard.press("Space");
    await page.waitForTimeout(300);
    await page.keyboard.up(key);
    await page.mouse.wheel(0, round % 2 === 0 ? 400 : -250);
    await page.evaluate((y) => scrollTo({ top: y, behavior: "instant" }), 200 + round * 150);
    await page.setViewportSize({ width: 1280 - round * 40, height: 800 - round * 20 });
    await page.waitForTimeout(200);
  }
  // The camera still works: the page moved while he played.
  expect(await page.evaluate(() => scrollY)).not.toBe(scrollBefore);
  await page.waitForTimeout(500);

  const inWindow = await page.evaluate(() => (window as unknown as { __roErrors: string[] }).__roErrors);
  const loops = [...inWindow, ...seen].filter((m) => /ResizeObserver/i.test(m));
  expect(loops).toEqual([]);
  expect((await gameStatus(serviceWorker, PAGE))?.playing).toBe(true); // no crash took the game down
});


// The previous task-after-paint strategy assumed the page would never become
// dirty between paint and that task. A host image sizing change disproves that.
// Exercise native host rAF writes while the wizard moves and the scanner works.
test("page layout churn during play never makes the extension force a layout", async ({ context, serviceWorker }) => {
  test.setTimeout(60_000);
  const page = await context.newPage();
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(PAGE);
  await toggleGame(serviceWorker, PAGE);
  await expect.poll(async () => (await gameStatus(serviceWorker, PAGE))?.playing, { timeout: 15_000 }).toBe(true);
  const before = (await gameStatus(serviceWorker, PAGE))!.rescans.restarts;
  const cdp = await context.newCDPSession(page);
  type E = { name: string; ts: number; args?: { beginData?: { stackTrace?: { url: string }[] }; data?: { stackTrace?: { url: string }[] } } };
  const forced: E[] = [];
  let start: number | undefined;
  const extensionUrl = new URL("/game.js", serviceWorker.url()).href;
  cdp.on("Tracing.dataCollected", (event) => {
    for (const e of event.value as unknown as E[]) {
      if (e.name === "webwiz-layout-churn") start = e.ts;
      if (e.name === "Layout" && [...(e.args?.beginData?.stackTrace ?? []), ...(e.args?.data?.stackTrace ?? [])].some((f) => f.url === extensionUrl)) forced.push(e);
    }
  });
  let ended = false;
  await cdp.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline.stack,blink.user_timing", transferMode: "ReportEvents" });
  try {
    await page.waitForTimeout(300);
    await page.evaluate(() => performance.mark("webwiz-layout-churn"));
    await page.keyboard.down("ArrowRight");
    const changed = await page.evaluate(async () => {
      const image = document.querySelector<HTMLImageElement>(".mw-parser-output img");
      if (!image) throw new Error("The layout-churn fixture must have a real image");
      const original = image.getAttribute("style");
      const height = Math.max(40, image.getBoundingClientRect().height);
      let writes = 0;
      try {
        for (let frame = 0; frame < 120; frame++) {
          await new Promise<void>((resolve) => requestAnimationFrame(() => {
            if (frame % 12 === 0) {
              image.style.height = `${height + (writes++ % 2 === 0 ? 35 : 0)}px`;
            }
            resolve();
          }));
        }
      } finally {
        if (original === null) image.removeAttribute("style");
        else image.setAttribute("style", original);
      }
      return writes;
    });
    expect(changed).toBe(10);
    await page.keyboard.up("ArrowRight");
    await expect.poll(async () => (await gameStatus(serviceWorker, PAGE))!.rescans.restarts).toBeGreaterThan(before);
    await expect.poll(async () => (await gameStatus(serviceWorker, PAGE))?.scan.complete, { timeout: 15_000 }).toBe(true);
    const done = new Promise<void>((resolve, reject) => cdp.once("Tracing.tracingComplete", (event) =>
      event.dataLossOccurred ? reject(new Error("Chrome dropped trace events")) : resolve()));
    await cdp.send("Tracing.end");
    ended = true;
    await done;
    expect(start).toBeDefined();
    expect(forced.filter((e) => e.ts >= start!)).toEqual([]);
    expect((await gameStatus(serviceWorker, PAGE))?.playing).toBe(true);
  } finally {
    await page.keyboard.up("ArrowRight");
    if (!ended) await cdp.send("Tracing.end").catch(() => {});
    await cdp.detach();
  }
});
