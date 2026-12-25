// P2 C2 (docs/plans/P2.md): the large-page report. Pure: measured runs in, the one-page
// report out. The bench (large-page.bench.ts) measures; this decides nothing on its own.
// The targets are the architect's proposal (the owner approves them; P3 A3 makes them gates).
import type { Summary } from "./debris-tape";

/** The proposed large-page targets: frames, the game's and pre-paint work per frame, the longest gap, and start-up. */
export const TARGETS = { fps: 55, gameP95Ms: 4, prePaintP95Ms: 4, longestGapMs: 100, playableMs: 500 } as const;

/** What he does while a window is measured: runs the whole page top to bottom, or breaks one stretch of it. */
export const PHASES = ["tour", "damage"] as const;
export type Phase = typeof PHASES[number];

export type Run = {
  fixture: string;
  phase: Phase;
  fps: number;
  gameFrameMs: Summary;
  prePaintMs: Summary;
  rafGapMs: Summary;
  /** Loose matter at the end of the window (pieces' atoms), and our layer's peak elements. */
  looseAtoms: number;
  layerElements: number;
  /** Every gap over the longest-gap target: the step the driver was on, and the browser's account of that frame. */
  longGaps: LongGap[];
};
/**
 * A gap over the target. `step` is the driver's step when the gap began ("4: place" is
 * the fourth stop's placement). `frame` is the long animation frame Chrome reported over
 * that gap, if any: its script time by script file, its style and layout time, and its
 * total. No frame, or one far shorter than the gap, means the main thread wasn't busy:
 * the time went elsewhere (the compositor, raster, a collection between frames).
 */
export type LongGap = { ms: number; step: string; frame?: { ms: number; layoutMs: number; scripts: { file: string; ms: number }[] } };
/** Summon to playable, per fixture: every summon, and their median. */
export type Playable = { fixture: string; times: number[]; medianMs: number };
export type Machine = { cpu: string; logicalCores: number; totalMemoryGb: number; os: string; chrome: string; commit: string; reference: boolean };

/** Each target a run misses, by name; none means it meets them all. */
export const misses = (r: Run): string[] => [
  ...(r.fps >= TARGETS.fps ? [] : ["fps"]),
  ...(r.gameFrameMs.p95 <= TARGETS.gameP95Ms ? [] : ["game p95"]),
  ...(r.prePaintMs.p95 <= TARGETS.prePaintP95Ms ? [] : ["pre-paint p95"]),
  ...(r.rafGapMs.max <= TARGETS.longestGapMs ? [] : ["longest gap"]),
];
export const playableHolds = (p: Playable): boolean => p.medianMs <= TARGETS.playableMs;
/**
 * The gate (owner decision 3, 2026-12-24): on the longest fixture, every target its start-up
 * and its runs miss, named "phase: target". Empty means the gate passes; a fixture with no
 * start-up or no runs to judge fails, so a broken lane can't pass.
 */
export const gateFailures = (fixture: string, playables: readonly Playable[], runs: readonly Run[]): string[] => {
  const start = playables.filter((p) => p.fixture === fixture);
  const mine = runs.filter((r) => r.fixture === fixture);
  if (start.length === 0 || mine.length < PHASES.length) return [`${fixture}: nothing to judge`];
  return [
    ...start.filter((p) => !playableHolds(p)).map(() => "start-up: playable"),
    ...mine.flatMap((r) => misses(r).map((m) => `${r.phase}: ${m}`)),
  ];
};
/** Every run and every start-up meets its targets, and there was something to judge. */
export const allHold = (playables: readonly Playable[], runs: readonly Run[]): boolean =>
  playables.length > 0 && runs.length > 0 && playables.every(playableHolds) && runs.every((r) => misses(r).length === 0);

const ms = (n: number) => n.toFixed(n < 10 ? 2 : 0);
const frameText = (g: LongGap) => {
  if (!g.frame) return "no long frame reported (the main thread wasn't busy)";
  const scripts = g.frame.scripts.length ? g.frame.scripts.map((x) => `${x.file} ${ms(x.ms)} ms`).join(", ") : "no script";
  return `long frame ${ms(g.frame.ms)} ms: ${scripts}; style and layout ${ms(g.frame.layoutMs)} ms`;
};
const longGapLines = (runs: readonly Run[]): string[] => {
  const rows = runs.flatMap((r) => r.longGaps.map((g) => `| ${r.fixture} | ${r.phase} | ${ms(g.ms)} ms | ${g.step} | ${frameText(g)} |`));
  return rows.length ? ["## Long gaps", "", "| Fixture | Phase | Gap | Step | What the browser saw |", "|---|---|---|---|---|", ...rows, ""] : [];
};
export const report = (machine: Machine, playables: readonly Playable[], runs: readonly Run[]): string => {
  const verdict = allHold(playables, runs) ? "**Every target met.**" : "**Not every target met** (each miss is named below).";
  const lines = [
    "# P2 C2: large pages",
    "",
    `${machine.cpu} × ${machine.logicalCores}, ${machine.totalMemoryGb.toFixed(0)} GB, ${machine.os}, Chrome ${machine.chrome}, commit ${machine.commit}.`,
    machine.reference ? "Run on the reference machine." : "**Not the reference machine: these numbers decide nothing.** Run with `WEBWIZ_REFERENCE=1` on the reference machine.",
    "",
    `Targets (proposed): ≥ ${TARGETS.fps} fps, game frame p95 ≤ ${TARGETS.gameP95Ms} ms, pre-paint p95 ≤ ${TARGETS.prePaintP95Ms} ms, longest gap ≤ ${TARGETS.longestGapMs} ms, playable ≤ ${TARGETS.playableMs} ms (median of summons).`,
    "",
    verdict,
    "",
    "## Start-up",
    "",
    "| Fixture | Median | Summons | |",
    "|---|---|---|---|",
    ...playables.map((p) => `| ${p.fixture} | ${ms(p.medianMs)} ms | ${p.times.map((t) => t.toFixed(0)).join(", ")} | ${playableHolds(p) ? "met" : "**missed**"} |`),
    "",
    "## Play",
    "",
    "| Fixture | Phase | fps | Game p95 | Pre-paint p95 | Longest gap | Loose atoms | Our elements | |",
    "|---|---|---|---|---|---|---|---|---|",
    ...runs.map((r) => {
      const m = misses(r);
      return `| ${r.fixture} | ${r.phase} | ${r.fps.toFixed(1)} | ${ms(r.gameFrameMs.p95)} ms | ${ms(r.prePaintMs.p95)} ms | ${ms(r.rafGapMs.max)} ms | ${r.looseAtoms} | ${r.layerElements} | ${m.length ? `**missed: ${m.join(", ")}**` : "met"} |`;
    }),
    "",
    ...longGapLines(runs),
    "Tour: he's placed on paragraphs spread from the top of the page to the bottom and runs and jumps on each, the view following. Damage: real kicks along five neighbouring paragraphs at the release drawn cap. Run twice: one run's p95 varies on a busy machine.",
    "",
  ];
  return lines.join("\n");
};
