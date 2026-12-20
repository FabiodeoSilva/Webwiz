// Deterministic renderer-only workload. No game, masks, storage, physics solver,
// screen measurement or permission changes. Bodies below are synthetic pose groups.
import type { DebrisAtom, DebrisViewport } from "@webwiz/render";

export const COUNTS = [10, 30, 100, 200, 512] as const;
export const PROFILES = ["dense", "mixed-scroll"] as const;
export type Profile = typeof PROFILES[number];
export type Mode = "dom" | "hybrid";
export type Scenario = { count: number; profile: Profile; groupSize: number; viewport: { width: number; height: number; dpr: number } };
export type TapeAtom = { atom: DebrisAtom; phase: "flying" | "resting" | "carried" };
export const BASE_Y = 50000;
export const PAGE_HEIGHT = 100000;

export const scenarioOf = (count: number, profile: Profile): Scenario => {
  if (!COUNTS.some((n) => n === count)) throw new RangeError("unsupported benchmark count");
  return {
    count, profile,
    groupSize: profile === "dense" && count <= 100 ? 1 : 4,
    viewport: profile === "dense" ? { width: 1280, height: 800, dpr: 1 } : { width: 800, height: 420, dpr: 2 },
  };
};

/** Document coordinates are not derived from current scroll, so jumps really
 * expose a different region of the same material. */
export const tapeView = (s: Scenario, frame: number): DebrisViewport => ({
  ...s.viewport, x: 0,
  y: s.profile === "mixed-scroll" && frame % 90 >= 60 && frame % 90 < 75 ? 80000 : BASE_Y - 80 + (s.profile === "mixed-scroll" ? (frame % 30) * 3 : 0),
});

export const tapeAt = (s: Scenario, frame: number): TapeAtom[] => {
  const cols = Math.max(1, Math.floor((s.viewport.width - 80) / (s.groupSize * 38 + 12)));
  return Array.from({ length: s.count }, (_, i) => {
    const g = Math.floor(i / s.groupSize), member = i % s.groupSize;
    const mixed = s.profile === "mixed-scroll";
    const phase = mixed && g === 0 ? "carried" : mixed && g % 5 === 1 ? "resting" : "flying";
    const moving = phase === "flying";
    const angle = moving ? Math.sin(frame * 0.06 + g * 0.29) * 0.22 : 0;
    const far = mixed && g % 11 === 3;
    const cx = 54 + (s.groupSize - 1) * 19 + (g % cols) * (s.groupSize * 38 + 12) + (moving ? Math.sin(frame * 0.09 + g) * 16 : 0);
    const cy = (far ? 80050 : BASE_Y + 45) + Math.floor(g / cols) * 23 + (moving ? Math.cos(frame * 0.08 + g) * 8 : 0);
    const dx = (member - (s.groupSize - 1) / 2) * 38;
    const rtl = mixed && i % 13 === 6;
    return { phase, atom: {
      id: `word:${i}`, x: cx + dx * Math.cos(angle), y: cy + dx * Math.sin(angle), w: 34, h: 18, angle,
      text: rtl ? "مرحبا" : mixed && i % 13 === 7 ? "école" : `w${i}`,
      style: { family: "Arial, sans-serif", sizePx: 14, weight: 400, italic: false, color: "#222", ...(rtl ? { dir: "rtl" as const } : {}) },
    } };
  });
};

export type Summary = { n: number; p50: number; p95: number; p99: number; max: number; mean: number };
export const summarize = (samples: readonly number[]): Summary => {
  if (!samples.length || samples.some((n) => !Number.isFinite(n) || n < 0)) throw new RangeError("invalid benchmark samples");
  const ordered = [...samples].sort((a, b) => a - b);
  const pct = (p: number) => ordered[Math.ceil(p * ordered.length) - 1]!;
  return { n: samples.length, p50: pct(0.5), p95: pct(0.95), p99: pct(0.99), max: ordered.at(-1)!, mean: samples.reduce((n, x) => n + x, 0) / samples.length };
};
export const ratio = (baseline: number, candidate: number): number | null => baseline > 0 && Number.isFinite(baseline) && Number.isFinite(candidate) ? candidate / baseline : null;
