// Big text on its ink (extension doc, Section 5.5, amended): on a captured page in real
// Chromium, a heading's surface lies on the top of its letters, read from the page's own
// pixels (not from measureText), between that top and 3 px above it, never below; text
// under 24 px keeps its rect's top. The test tab sets one heading to 220 px before the
// summon (the owner's playtest size); the game itself never touches the page.
import { articleUrl, expect, gameCall, gameStatus, test, toggleGame } from "./fixtures";

type Platform = { x0: number; x1: number; y: number; blockId: number; charStart: number; charEnd: number; kind: string };
type Level = { platforms: Platform[] };
type Run = { x0: number; x1: number; top: number; bottom: number; size: number };

test("big text: surfaces on the ink (220 px and the page's own big letters), body text on its rect", async ({ context, serviceWorker }) => {
  test.setTimeout(90_000);
  const url = articleUrl("Hebrew_alphabet", "legacy");
  const tab = await context.newPage();
  await tab.setViewportSize({ width: 1280, height: 800 });
  await tab.goto(url);
  const big = await tab.evaluate(async () => {
    const h = document.querySelector<HTMLElement>("#mw-content-text .mw-parser-output h2")!;
    h.style.fontSize = "220px";
    h.style.whiteSpace = "nowrap";
    await document.fonts.ready;
    const runs = (el: Element) => {
      const out: { x0: number; x1: number; top: number; bottom: number; size: number }[] = [];
      const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        if (!(n.textContent ?? "").trim()) continue;
        const r = document.createRange();
        r.selectNodeContents(n);
        const size = parseFloat(getComputedStyle(n.parentElement!).fontSize);
        for (const b of r.getClientRects()) if (b.width > 0) out.push({ x0: b.left + scrollX, x1: b.right + scrollX, top: b.top + scrollY, bottom: b.bottom + scrollY, size });
      }
      return out;
    };
    // The page's own big text too: Hebrew alphabet draws its letters large in its tables.
    const own = runs(document.querySelector("#mw-content-text .mw-parser-output")!).filter((r) => r.size >= 24 && r.size < 200);
    return { heading: runs(h).filter((r) => r.size >= 200), title: own };
  });
  expect(big.heading.length).toBeGreaterThan(0);
  expect(big.title.length).toBeGreaterThan(0);

  // The ink's top, from the page's pixels before the game is summoned: the first row with a dark pixel.
  const inkTop = async (r: Run) => {
    const png = await tab.screenshot({ fullPage: true, clip: { x: r.x0, y: r.top, width: r.x1 - r.x0, height: r.bottom - r.top } });
    const row = await tab.evaluate(async (src) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = new OffscreenCanvas(img.width, img.height);
      const g = c.getContext("2d")!;
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, img.width, img.height).data;
      for (let y = 0; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const i = (y * img.width + x) * 4;
          // Letters are near black (#202122); table borders (#a2a9b1) and backgrounds are lighter.
          if (d[i]! + d[i + 1]! + d[i + 2]! < 3 * 128) return y; // device px = css px at scale 1
        }
      }
      return -1;
    }, `data:image/png;base64,${png.toString("base64")}`);
    expect(row).toBeGreaterThanOrEqual(0);
    return r.top + row;
  };
  const heads = await Promise.all(big.heading.map(async (r) => ({ r, ink: await inkTop(r) })));
  const titles = await Promise.all(big.title.slice(0, 40).map(async (r) => ({ r, ink: await inkTop(r) })));

  await toggleGame(serviceWorker, url);
  await expect.poll(async () => (await gameStatus(serviceWorker, url))?.scan.complete, { timeout: 20_000 }).toBe(true);
  const level = await gameCall<Level>(serviceWorker, url, "level");
  const lines = level.platforms.filter((p) => p.kind === "line");

  const surfaceOver = (r: Run) => lines.filter((p) => p.x1 > r.x0 + 1 && p.x0 < r.x1 - 1 && p.y >= r.top - 0.5 && p.y <= r.bottom);
  for (const { r } of heads) expect(surfaceOver(r).length, "a surface on the 220 px heading").toBeGreaterThan(0);
  let checked = 0;
  for (const { r, ink } of [...heads, ...titles]) {
    const over = surfaceOver(r);
    checked += over.length;
    for (const p of over) {
      expect(p.y, `${r.size} px: never below the ink (${ink})`).toBeLessThanOrEqual(ink);
      expect(ink - p.y, `${r.size} px: within 3 px above the ink`).toBeLessThanOrEqual(3);
    }
  }

  expect(checked, "surfaces checked on big text").toBeGreaterThan(5);

  // Text under 24 px keeps its rect: every line surface outside the big runs sits on some text rect's top.
  const tops = await tab.evaluate(() => {
    const out: number[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const el = n.parentElement;
      if (!el || parseFloat(getComputedStyle(el).fontSize) >= 24) continue;
      const r = document.createRange();
      r.selectNodeContents(n);
      for (const b of r.getClientRects()) if (b.width > 0) out.push(b.top + scrollY);
      for (let k = 0; k < (n.textContent ?? "").length; k++) {
        r.setStart(n, k); r.setEnd(n, k + 1);
        for (const b of r.getClientRects()) if (b.width > 0) out.push(b.top + scrollY);
      }
    }
    return [...new Set(out.map((t) => Math.round(t * 64) / 64))];
  });
  const topSet = new Set(tops);
  const inBig = (p: Platform) => [...big.heading, ...big.title].some((r) => p.x1 > r.x0 && p.x0 < r.x1 && p.y >= r.top - 0.5 && p.y <= r.bottom);
  const moved = lines.filter((p) => !inBig(p) && !topSet.has(Math.round(p.y * 64) / 64));
  expect(moved.slice(0, 5), "body surfaces off their rects").toEqual([]);
});

// The safe cases (followup triage, ruling 4), each on its own heading of the same page, read
// from the page's own pixels: the first row with a near-black pixel. Trimmed cases sit on that
// row (within 3 px above, never below); the kept cases sit on their rect's top. DPR 2 reads its
// screenshot in device px. The late font is a face the page asks for but hasn't loaded at the scan.
type Case = { name: string; css: Record<string, string>; text?: string; dir?: "rtl"; late?: true; keeps: boolean };
const CASES: Case[] = [
  { name: "plain", css: { fontSize: "150px" }, keeps: false },
  { name: "scaleY 0.5", css: { fontSize: "150px", transform: "scaleY(0.5)", transformOrigin: "top left" }, keeps: true },
  { name: "scaleY 1.5", css: { fontSize: "150px", transform: "scaleY(1.5)", transformOrigin: "top left" }, keeps: true },
  // A pale shadow above the letters: paint, not matter, and not near-black, so the oracle reads the letters.
  { name: "shadow", css: { fontSize: "150px", textShadow: "0 -30px 0 rgb(255, 170, 170)" }, keeps: false },
  { name: "g I", css: { fontSize: "150px" }, text: "g I", keeps: false },
  { name: "RTL", css: { fontSize: "150px" }, text: "אבג", dir: "rtl", keeps: false },
  { name: "just under", css: { fontSize: "20px" }, keeps: true },
  { name: "late font", css: { fontSize: "150px", fontFamily: "WebWizLate, serif" }, late: true, keeps: true },
];

for (const dpr of [1, 2]) test.describe(`at DPR ${dpr}`, () => {
  test.use({ dpr });
  test(`big text, the safe cases (ruling 4) at DPR ${dpr}`, async ({ context, serviceWorker }) => {
    test.setTimeout(120_000);
    const url = articleUrl("Hebrew_alphabet", "legacy");
    const tab = await context.newPage();
    await tab.setViewportSize({ width: 1280, height: 800 });
    await tab.goto(url);
    expect(await tab.evaluate(() => devicePixelRatio)).toBe(dpr);
    const cases = dpr === 1 ? CASES : CASES.filter((c) => c.name === "plain" || c.name === "scaleY 0.5");
    const runs = await tab.evaluate(async (cases) => {
      const hs = [...document.querySelectorAll<HTMLElement>("#mw-content-text .mw-parser-output h2")];
      // A face the page names but never loads before the scan (no source it can fetch): fonts.check is false.
      document.fonts.add(new FontFace("WebWizLate", "url(data:font/woff2;base64,AAAA)"));
      await document.fonts.ready;
      return cases.map((c, i) => {
        const h = hs[i]!;
        Object.assign(h.style as unknown as Record<string, string>, c.css, { whiteSpace: "nowrap", display: "block" });
        if (c.text !== undefined) h.textContent = c.text;
        if (c.dir) h.dir = c.dir;
        const out: { x0: number; x1: number; top: number; bottom: number }[] = [];
        const walk = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n; n = walk.nextNode()) {
          if (!(n.textContent ?? "").trim()) continue;
          const r = document.createRange();
          r.selectNodeContents(n);
          for (const b of r.getClientRects()) if (b.width > 0) out.push({ x0: b.left + scrollX, x1: b.right + scrollX, top: b.top + scrollY, bottom: b.bottom + scrollY });
        }
        return out.sort((a, b) => b.x1 - b.x0 - (a.x1 - a.x0))[0] ?? null;
      });
    }, cases);
    const inkTop = async (r: Run) => {
      const png = await tab.screenshot({ fullPage: true, clip: { x: r.x0, y: r.top, width: r.x1 - r.x0, height: r.bottom - r.top } });
      const row = await tab.evaluate(async (src) => {
        const img = new Image();
        img.src = src;
        await img.decode();
        const c = new OffscreenCanvas(img.width, img.height);
        const g = c.getContext("2d")!;
        g.drawImage(img, 0, 0);
        const d = g.getImageData(0, 0, img.width, img.height).data;
        for (let y = 0; y < img.height; y++) for (let x = 0; x < img.width; x++) {
          const i = (y * img.width + x) * 4;
          if (d[i]! + d[i + 1]! + d[i + 2]! < 3 * 128) return { y, h: img.height };
        }
        return { y: -1, h: img.height };
      }, `data:image/png;base64,${png.toString("base64")}`);
      expect(row.y).toBeGreaterThanOrEqual(0);
      if (dpr !== 1) expect(row.h, "the screenshot is in device px").toBeGreaterThan((r.bottom - r.top) * 1.5);
      return r.top + (row.y * (r.bottom - r.top)) / row.h; // device px back to css px
    };
    const read = await Promise.all(cases.map(async (c, i) => {
      const r = runs[i];
      expect(r, `${c.name}: a run`).toBeTruthy();
      return { c, r: { ...r!, size: 0 }, ink: await inkTop({ ...r!, size: 0 }) };
    }));

    await toggleGame(serviceWorker, url);
    await expect.poll(async () => (await gameStatus(serviceWorker, url))?.scan.complete, { timeout: 20_000 }).toBe(true);
    const lines = (await gameCall<Level>(serviceWorker, url, "level")).platforms.filter((p) => p.kind === "line");
    for (const { c, r, ink } of read) {
      const over = lines.filter((p) => p.x1 > r.x0 + 1 && p.x0 < r.x1 - 1 && p.y >= r.top - 0.5 && p.y <= r.bottom);
      expect(over.length, `${c.name}: a surface over the run`).toBeGreaterThan(0);
      for (const p of over) {
        expect(p.y, `${c.name}: never below the ink (${ink})`).toBeLessThanOrEqual(ink);
        if (c.keeps) expect(Math.abs(p.y - r.top), `${c.name}: keeps its rect (${r.top})`).toBeLessThanOrEqual(0.5);
        else expect(ink - p.y, `${c.name}: within 3 px above the ink`).toBeLessThanOrEqual(3);
      }
    }
  });
});
