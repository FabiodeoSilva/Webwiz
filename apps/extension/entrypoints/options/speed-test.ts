// The lab's speed test (owner, 2026-12-27: "It's still very slow. It's 30 frames per second").
// Run on the owner's own machine, where the cost is: one part of the scene off at a time, the
// frame rate measured each way, and a verdict to paste back. Measured, never guessed: the cloud
// machine that builds the lab has no graphics card, so its numbers can't say what costs time here.
// Changes only what's drawn, for the length of the test, and puts it all back.
import type { GameInstance } from "../../lib/game-instance";

type Pass = { id: string; css?: string; hosts?: readonly ("game" | "hud")[] };
const SKY = "svg.sky, svg.sky-live { display: none !important; }";
const STILL = ".sky-live .tw, .sky-live .wind { animation: none !important; }";
const PANELS = "#pocket, #tray, .glove-hint, .bench, .planes-stack { display: none !important; }";
const EFFECTS = "* { filter: none !important; backdrop-filter: none !important; box-shadow: none !important; text-shadow: none !important; }";
export const SPEED_PASSES: readonly Pass[] = [
  { id: "asIs" },
  { id: "noSky", css: SKY },
  { id: "skyStill", css: STILL },
  { id: "noGame", hosts: ["game"] },
  { id: "noHud", hosts: ["hud"] },
  { id: "noPanels", css: PANELS },
  { id: "noEffects", css: EFFECTS },
  { id: "nothing", css: [SKY, PANELS, EFFECTS].join("\n"), hosts: ["game", "hud"] },
];
const SETTLE_MS = 500, MEASURE_MS = 1500;

export type PassResult = { id: string; fps: number; slow: number; ourMs: number };

/** What the passes say: the frame rate with nothing of ours drawn, else the part that costs most. */
export const speedVerdict = (r: readonly PassResult[]): { key: string; part?: string; fps: number; gain?: number } => {
  const asIs = r.find((p) => p.id === "asIs")!, nothing = r.find((p) => p.id === "nothing")!;
  if (asIs.fps >= 55) return { key: "labSpeedFine", fps: asIs.fps };
  if (nothing.fps < 45) return { key: "labSpeedCapped", fps: nothing.fps };
  const parts = r.filter((p) => p.id !== "asIs" && p.id !== "nothing").sort((a, b) => b.fps - a.fps);
  const best = parts[0]!;
  if (best.fps - asIs.fps < 5) return { key: "labSpeedSpread", fps: asIs.fps, gain: nothing.fps - asIs.fps };
  return { key: "labSpeedPart", part: best.id, fps: asIs.fps, gain: best.fps - asIs.fps };
};

const measure = (game: () => GameInstance | undefined) => new Promise<Omit<PassResult, "id">>((done) => {
  const gaps: number[] = [];
  let work = 0, n = 0, last = 0;
  const t0 = performance.now();
  const frame = (now: number) => {
    if (last) gaps.push(now - last);
    last = now;
    const ms = game()?.status().perf.lastFrameMs;
    if (ms !== undefined) { work += ms; n++; }
    if (now - t0 < MEASURE_MS) requestAnimationFrame(frame);
    else done({
      fps: Math.round((gaps.length * 1000) / gaps.reduce((a, b) => a + b, 0)),
      slow: Math.round((100 * gaps.filter((g) => g > 20).length) / Math.max(1, gaps.length)),
      ourMs: n ? Math.round((10 * work) / n) / 10 : 0,
    });
  };
  requestAnimationFrame(frame);
});

export const runSpeedTest = async (game: () => GameInstance | undefined, onPass: (i: number, of: number) => void): Promise<PassResult[]> => {
  const style = document.createElement("style");
  document.head.append(style);
  const results: PassResult[] = [];
  try {
    for (const [i, pass] of SPEED_PASSES.entries()) {
      onPass(i + 1, SPEED_PASSES.length);
      style.textContent = pass.css ?? "";
      const [docHost, hudHost] = game()?.layerHosts?.() ?? [];
      const hidden = [...(pass.hosts?.includes("game") && docHost ? [docHost] : []), ...(pass.hosts?.includes("hud") && hudHost ? [hudHost] : [])];
      const was = hidden.map((h) => h.style.visibility);
      for (const h of hidden) h.style.visibility = "hidden";
      await new Promise((r) => setTimeout(r, SETTLE_MS));
      results.push({ id: pass.id, ...(await measure(game)) });
      hidden.forEach((h, k) => { h.style.visibility = was[k]!; });
    }
  } finally {
    style.remove();
  }
  return results;
};

/** The text to paste back: each pass, then the machine's size (no page, no person: the lab's own numbers). */
export const speedReport = (r: readonly PassResult[], t: (k: string) => string): string => [
  `${t("labSpeedTitle")}: ${innerWidth}×${innerHeight} px · ${devicePixelRatio}× · ${navigator.hardwareConcurrency ?? "?"} ${t("labSpeedCores")}`,
  ...r.map((p) => `${t(`labSpeed_${p.id}`).padEnd(26)} ${String(p.fps).padStart(3)} fps · ${String(p.slow).padStart(3)}% ${t("labSpeedSlow")} · ${t("labSpeedOurs")} ${p.ourMs} ms`),
].join("\n");
