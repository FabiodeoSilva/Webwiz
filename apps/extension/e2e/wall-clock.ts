// Wall-clock gates (ADR-022 decision 3, as P3 A3 ruling 1 decides). The targets don't change;
// where they apply does:
// - On the reference machine (WEBWIZ_REFERENCE=1), before tester builds: the absolute targets.
// - In CI's nightly timing lane: only a regression of more than 15% against main's baseline,
//   measured by the same specs on the same runner just before (WEBWIZ_TIMING_BASELINE).
// - Anywhere else: recorded, not gated.
// Every reading is appended to WEBWIZ_TIMING_RECORD (JSON lines) when it is set, so one run's
// record is the next run's baseline.
import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

/** P3 A3 ruling 1: the nightly fails only past this paired regression. */
export const REGRESSION_ALLOWED = 0.15;

type Reading = { key: string; value: number };
let baseline: Map<string, number> | null | undefined;
const baselineOf = (): Map<string, number> | null => {
  if (baseline !== undefined) return baseline;
  const path = process.env["WEBWIZ_TIMING_BASELINE"];
  baseline = path && existsSync(path)
    ? new Map(readFileSync(path, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l) as Reading).map((r) => [r.key, r.value]))
    : null;
  return baseline;
};

export type WallClockMode = "absolute" | "paired" | "record";
export const wallClockMode = (): WallClockMode =>
  process.env["WEBWIZ_REFERENCE"] === "1" ? "absolute" : baselineOf() ? "paired" : "record";

/**
 * One wall-clock reading against its target: `atMost` (lower is better) or `atLeast`.
 * The key is the test's title and the name, so the same specs on two builds pair up.
 */
export const wallClock = (name: string, value: number, bound: { atMost: number } | { atLeast: number }, message?: string) => {
  const info = test.info();
  const key = `${info.titlePath.slice(1).join(" › ")} › ${name}`;
  const record = process.env["WEBWIZ_TIMING_RECORD"];
  if (record) appendFileSync(record, `${JSON.stringify({ key, value } satisfies Reading)}\n`);
  const mode = wallClockMode();
  const base = baselineOf()?.get(key);
  info.annotations.push({ type: "wall-clock", description: JSON.stringify({ name, value, bound, mode, base: base ?? null }) });
  const label = `${message ?? name}: ${value}`;
  if (mode === "absolute") {
    if ("atMost" in bound) expect(value, label).toBeLessThanOrEqual(bound.atMost);
    else expect(value, label).toBeGreaterThanOrEqual(bound.atLeast);
  } else if (mode === "paired" && base !== undefined && Number.isFinite(base) && base > 0) {
    const vs = `${label} against main's ${base} on this runner (more than ${REGRESSION_ALLOWED * 100}% worse fails)`;
    if ("atMost" in bound) expect(value, vs).toBeLessThanOrEqual(base * (1 + REGRESSION_ALLOWED));
    else expect(value, vs).toBeGreaterThanOrEqual(base * (1 - REGRESSION_ALLOWED));
  }
};
