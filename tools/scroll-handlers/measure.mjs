#!/usr/bin/env node
// The page's own scroll-handler time per frame while the page scrolls a little every
// frame, as the continuous-follow camera does (S1 round 1, ruling 2: ask if p95 passes
// 1 ms). Manual only, never in CI: it needs live pages, since fixtures carry no
// Wikipedia scripts. Rerun it when a skin or a heavy gadget changes.
//
//   pnpm measure:scroll United_States Mount_Everest Hebrew_alphabet Photosynthesis
//
// Each page is loaded once, anonymously, with no game and no extension. Keep runs rare.
import { createRequire } from "node:module";
const { chromium } = createRequire(new URL("../../apps/extension/package.json", import.meta.url))("@playwright/test");

const titles = process.argv.slice(2);
if (titles.length === 0) {
  console.error("usage: pnpm measure:scroll <Title> [<Title>...]");
  process.exit(2);
}
// Identify ourselves as fixture-capture does (Wikimedia's User-Agent policy); contact
// details only from WIKIMEDIA_CONTACT, never by default. Headless Chrome's own agent gets 429.
const USER_AGENT = `WebWizard-scroll-measure/0.1 (scroll-handler timing for a browser game; read-only${process.env["WIKIMEDIA_CONTACT"] ? `; ${process.env["WIKIMEDIA_CONTACT"]}` : ""})`;
const browser = await chromium.launch();
const out = [];
for (const title of titles) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, userAgent: USER_AGENT });
  const page = await context.newPage();
  const res = await page.goto(`https://en.wikipedia.org/wiki/${encodeURIComponent(title)}`, { waitUntil: "load" });
  // A refused or missing page would measure nothing and print zeros: stop instead.
  if (!res || res.status() !== 200) throw new Error(`${title}: HTTP ${res?.status() ?? "no response"} (${await page.title()})`);
  await page.waitForTimeout(3000); // let the page's scripts (ResourceLoader modules) arrive
  const cdp = await context.newCDPSession(page);
  const events = [];
  cdp.on("Tracing.dataCollected", (e) => events.push(...e.value));
  const done = new Promise((r) => cdp.once("Tracing.tracingComplete", r));
  await cdp.send("Tracing.start", { categories: "devtools.timeline,disabled-by-default-devtools.timeline", transferMode: "ReportEvents" });
  // 20 s of follow: a critically damped spring after a target that walks down the page
  // like a wizard (runs, falls, lands), one instant scroll per animation frame.
  const frames = await page.evaluate(
    () =>
      new Promise((resolve) => {
        const max = document.documentElement.scrollHeight - innerHeight;
        let at = scrollY;
        let v = 0;
        let target = at;
        let last = performance.now();
        const start = last;
        let n = 0;
        const tick = (t) => {
          const dt = Math.min(0.1, (t - last) / 1000);
          last = t;
          const phase = ((t - start) / 1000) % 2;
          target = Math.min(max - 1, target + (phase < 1.2 ? 40 : 600) * dt); // a walk, then a fall
          const w = 8;
          const e = at - target;
          const k = v + w * e;
          const d = Math.exp(-w * dt);
          at = target + (e + k * dt) * d;
          v = (v - w * k * dt) * d;
          window.scrollTo({ left: 0, top: Math.round(at), behavior: "instant" });
          n++;
          if (t - start < 20_000) requestAnimationFrame(tick);
          else resolve(n);
        };
        requestAnimationFrame(tick);
      }),
  );
  await cdp.send("Tracing.end");
  await done;
  // Per frame: the time in `scroll` event dispatches on the page's main thread.
  const main = events.find((e) => e.name === "TracingStartedInBrowser")?.args?.data?.frames?.[0];
  const dispatches = events.filter((e) => e.name === "EventDispatch" && e.args?.data?.type === "scroll" && e.ph === "X");
  // One frame's dispatches (the window's, and any element's) run together: group those within 8 ms.
  const sorted = dispatches.filter((d) => d.tid === dispatches[0]?.tid).sort((x, y) => x.ts - y.ts);
  const perFrame = new Map();
  let group = -1;
  let groupTs = -Infinity;
  for (const d of sorted) {
    if (d.ts - groupTs > 8000) {
      group++;
      groupTs = d.ts;
    }
    perFrame.set(group, (perFrame.get(group) ?? 0) + d.dur / 1000);
  }
  const ms = [...perFrame.values()];
  // Frames with no scroll dispatch count as 0, up to the frames the page scrolled in.
  while (ms.length < frames) ms.push(0);
  ms.sort((a, b) => a - b);
  const q = (p) => ms[Math.min(ms.length - 1, Math.floor(ms.length * p))];
  out.push({ title, frames, dispatches: dispatches.length, p50: q(0.5).toFixed(3), p95: q(0.95).toFixed(3), p99: q(0.99).toFixed(3), max: ms.at(-1).toFixed(3), main: main ? "ok" : "?" });
  await context.close();
}
await browser.close();
console.log(JSON.stringify(out, null, 1));
