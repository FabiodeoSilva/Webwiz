// B4 (docs/plans/P2.md): the letter-budget report. Pure: measured runs in, the one-page
// report and its recommendation out. The bench (letters.bench.ts) measures; this decides
// nothing on its own. The owner decides the cap and the renderer.
import type { Summary } from "./debris-tape";

/** The drawn-letter loads B4 measures. */
export const LOADS = [30, 60, 120, 200] as const;
/**
 * What each renderer is: the release DOM renderer, the preview build's two (ADR-028), and
 * the architect's two variants of 2026-12-24 in the preview build: one element per rigid
 * body, and dormant islands baked into canvas tiles. Ties go in this order.
 */
export const RENDERERS = ["dom", "preview-dom", "preview-canvas", "preview-body", "preview-bake"] as const;
export type Renderer = typeof RENDERERS[number];

/**
 * The large-page targets the architect proposes (P2 plan, owner decisions; not yet gates):
 * at least 55 fps, a game frame p95 of at most 4 ms, no gap between frames over 100 ms.
 */
export const TARGETS = { fps: 55, gameP95Ms: 4, longestGapMs: 100 } as const;

export type Point = {
  renderer: Renderer;
  /** The drawn cap set for this point. */
  load: number;
  /** Loose letters seen while measuring (each sample is one status read). */
  atoms: { min: number; mean: number; max: number };
  /** Whether the load was reached (at least 90% of it) before measuring began. */
  reached: boolean;
  fps: number;
  gameFrameMs: Summary;
  rafGapMs: Summary;
  /** Our layer's elements, peak while measuring. */
  layerElements: number;
  /** Heap in use after a collection, MB, and the page's DOM nodes, both after measuring. */
  heapMb: number;
  domNodes: number;
  /** Letters a canvas drew, peak: the debris canvas, or the baked tiles (0 for the DOM renderers). */
  canvasAtoms: number;
  /** Body elements built and islands painted while measuring (preview-body and preview-bake; 0 for the others). */
  rebuilds: number;
};

export type Machine = { cpu: string; logicalCores: number; totalMemoryGb: number; os: string; chrome: string; commit: string; reference: boolean };

/** Whether a point meets every target. A load never reached doesn't count as held. */
export const holds = (p: Point): boolean =>
  p.reached && p.fps >= TARGETS.fps && p.gameFrameMs.p95 <= TARGETS.gameP95Ms && p.rafGapMs.max <= TARGETS.longestGapMs;

/** The highest load a renderer holds with every lower load held too (0: not even the first). */
export const heldUpTo = (points: readonly Point[], renderer: Renderer): number => {
  let held = 0;
  for (const load of LOADS) {
    const p = points.find((q) => q.renderer === renderer && q.load === load);
    if (!p || !holds(p)) break;
    held = load;
  }
  return held;
};

export type Recommendation = { cap: number; renderer: Renderer; why: string };

/**
 * The proposal: the highest load any renderer holds, drawn by the renderer that holds it.
 * Ties go to the release DOM renderer (what players get today, ADR-028), then the
 * preview's DOM renderer. If nothing holds 30, the cap stays at 30 and the cost is looked at.
 */
export const recommend = (points: readonly Point[]): Recommendation => {
  const best = RENDERERS.map((r) => ({ r, held: heldUpTo(points, r) })).reduce((a, b) => (b.held > a.held ? b : a));
  if (best.held === 0) return { cap: 30, renderer: "dom", why: "No renderer met every target even at 30 drawn letters: keep today's cap of 30 and the DOM renderer, and look at where the frame goes before raising it." };
  const others = RENDERERS.filter((r) => r !== best.r).map((r) => `${r} held ${heldUpTo(points, r) || "none"}`).join(", ");
  return { cap: best.held, renderer: best.r, why: `${best.r} met every target up to ${best.held} drawn letters (${others}). Ties go to the release DOM renderer.` };
};

const ms = (n: number) => n.toFixed(2);

/** The one-page report, markdown. */
export const report = (machine: Machine, points: readonly Point[]): string => {
  const rec = recommend(points);
  const rows = RENDERERS.flatMap((r) => LOADS.map((load) => points.find((p) => p.renderer === r && p.load === load)).filter((p): p is Point => !!p).map((p) =>
    `| ${p.renderer} | ${p.load} | ${p.reached ? "" : "not reached: "}${Math.round(p.atoms.mean)} (${p.atoms.min}–${p.atoms.max}) | ${p.fps.toFixed(1)} | ${ms(p.gameFrameMs.p50)} / ${ms(p.gameFrameMs.p95)} / ${ms(p.gameFrameMs.p99)} | ${Math.round(p.rafGapMs.max)} | ${p.layerElements} | ${p.canvasAtoms} | ${p.rebuilds} | ${p.heapMb.toFixed(1)} | ${p.domNodes} | ${holds(p) ? "yes" : "no"} |`));
  return [
    "# B4: letter budgets",
    "",
    `**Machine:** ${machine.cpu}, ${machine.logicalCores} logical cores, ${machine.totalMemoryGb.toFixed(0)} GB, ${machine.os}, Chrome ${machine.chrome}. ${machine.reference ? "**The reference machine.**" : "**Not the reference machine:** these numbers don't decide B4."}`,
    `**Commit:** ${machine.commit}. **Page:** the longest fixture, at 1280 × 800. **Load:** real kicks, no scripted breaks; the drawn cap set to each load.`,
    "",
    `**Recommendation (the owner decides):** a drawn-letter cap of **${rec.cap}**, drawn by **${rec.renderer}**. ${rec.why}`,
    "",
    `**Targets** (the architect's proposed large-page targets, not yet gates): ≥ ${TARGETS.fps} fps, game frame p95 ≤ ${TARGETS.gameP95Ms} ms, longest gap ≤ ${TARGETS.longestGapMs} ms.`,
    "",
    "| Renderer | Cap | Loose letters, mean (range) | fps | Game frame p50 / p95 / p99, ms | Longest gap, ms | Our elements | Canvas letters | Rebuilds | Heap, MB | Page DOM nodes | Holds |",
    "|---|---|---|---|---|---|---|---|---|---|---|---|",
    ...rows,
    "",
    "- **dom** is the release build: what players get. The four **preview-** renderers are one preview build, so they differ only in how loose letters are drawn: each its own element (**preview-dom**), the debris canvas (**preview-canvas**, ADR-028), one element per rigid body (**preview-body**), or dormant islands painted once into canvas tiles with awake letters as elements (**preview-bake**). The preview build also keeps letters dormant outside the live zone (ADR-030).",
    "- Every renderer does no work for letters outside the view (plus one view on each side) and no DOM writes for letters asleep.",
    "- The measurement builds raise the physics body limit and the pooled-hole budget to the largest load; nothing else differs from their usual builds.",
    "- Heap and DOM nodes are read after a garbage collection, at the end of each load's window.",
    "",
  ].join("\n");
};
