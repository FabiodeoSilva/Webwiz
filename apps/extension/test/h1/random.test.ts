// H1's randomized sequences (docs/plans/H1.md): seeded runs at 0 and 250 ms.
// H1_SEEDS sets how many per latency: 1,000 in `pnpm test` (about 6 s for both), and
// 10,000 for H1's evidence run (about 60 s; H1_STATS=<file> writes the counts the
// report quotes). A failing seed prints its steps; it's shrunk by hand into a named
// test in named.test.ts. The runs together must exercise every operation status,
// claim decision and fault: a harness that never reaches a case proves nothing about it.
import { appendFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { runSeed } from "./sequences";

const SEEDS = Number(process.env["H1_SEEDS"] ?? 1000);
const FIRST = Number(process.env["H1_FIRST_SEED"] ?? 1);
/** Where to write the counts (the H1 report quotes them). */
const STATS = process.env["H1_STATS"];

const MUST_SEE = [
  "op:ok",
  "op:stale",
  "op:invalid",
  "op:full",
  "op:expired",
  "op:conflict",
  "claim:relay:commit",
  "claim:relay:duplicate",
  "claim:relay:superseded",
  "claim:resume:commit",
  "crash:before-set",
  "crash:after-set",
  "recover:bagged",
  "recover:kept",
  "keptInHand",
  "reconnecting",
  "elsewhere",
];

describe.each([0, 250])("H1 random sequences at %i ms", (latencyMs) => {
  it(`${SEEDS} seeds keep every invariant, and reach every case`, { timeout: 0 }, async () => {
    const total = new Map<string, number>();
    let steps = 0;
    for (let seed = FIRST; seed < FIRST + SEEDS; seed++) {
      const run = await runSeed(seed, latencyMs);
      steps += run.steps.length;
      for (const [k, v] of run.stats) total.set(k, (total.get(k) ?? 0) + v);
    }
    if (STATS) appendFileSync(STATS, `${latencyMs} ms, seeds ${FIRST}..${FIRST + SEEDS - 1}, ${steps} steps: ${JSON.stringify(Object.fromEntries([...total].sort()))}\n`);
    if (SEEDS >= 200) expect(MUST_SEE.filter((k) => !total.has(k))).toEqual([]);
  });
});
