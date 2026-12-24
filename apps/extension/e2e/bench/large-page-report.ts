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
};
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
/** Every run and every start-up meets its targets, and there was something to judge. */
export const allHold = (playables: readonly Playable[], runs: readonly Run[]): boolean =>
  playables.length > 0 && runs.length > 0 && playables.every(playableHolds) && runs.every((r) => misses(r).length === 0);

const ms = (n: number) => n.toFixed(n < 10 ? 2 : 0);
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
    "Tour: he's placed on paragraphs spread from the top of the page to the bottom and runs and jumps on each, the view following. Damage: real kicks along five neighbouring paragraphs at the release drawn cap. Run twice: one run's p95 varies on a busy machine.",
    "",
  ];
  return lines.join("\n");
};
