// Gate: game.js, assets included, is at most 400 KB gzipped (extension doc, Section 9).
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { OUTPUT_DIR } from "./build-output.ts";

export const GAME_JS_BUDGET_BYTES = 400 * 1024;

export const gzippedSize = (file: string): number => gzipSync(readFileSync(file), { level: 9 }).length;

export const checkBundleSize = (): { problems: string[]; report: string } => {
  const size = gzippedSize(join(OUTPUT_DIR, "game.js"));
  const report = `game.js: ${(size / 1024).toFixed(1)} KB gzipped of ${GAME_JS_BUDGET_BYTES / 1024} KB`;
  return { problems: size > GAME_JS_BUDGET_BYTES ? [`${report}: over budget`] : [], report };
};
