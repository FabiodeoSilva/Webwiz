// Gate: game.js, assets included, is at most 400 KB gzipped (extension doc, Section 9),
// and relay.js stays under 1 KB (ADR-016).
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { OUTPUT_DIR } from "./build-output.ts";

export const GAME_JS_BUDGET_BYTES = 400 * 1024;

export const gzippedSize = (file: string): number => gzipSync(readFileSync(file), { level: 9 }).length;

/** The relay runs in every Wikipedia page load during play, so it stays under 1 KB (ADR-016). */
export const RELAY_JS_BUDGET_BYTES = 1024;

export const checkBundleSize = (): { problems: string[]; report: string } => {
  const size = gzippedSize(join(OUTPUT_DIR, "game.js"));
  const relay = statSync(join(OUTPUT_DIR, "relay.js")).size;
  const report = `game.js: ${(size / 1024).toFixed(1)} KB gzipped of ${GAME_JS_BUDGET_BYTES / 1024} KB; relay.js: ${relay} B of ${RELAY_JS_BUDGET_BYTES} B`;
  const problems: string[] = [];
  if (size > GAME_JS_BUDGET_BYTES) problems.push(`game.js is ${(size / 1024).toFixed(1)} KB gzipped: over budget`);
  if (relay > RELAY_JS_BUDGET_BYTES) problems.push(`relay.js is ${relay} B: over its 1 KB budget (ADR-016)`);
  return { problems, report };
};
