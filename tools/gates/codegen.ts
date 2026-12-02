// Gate: no code generation in the game (extension doc, Sections 4.3 and 11.1;
// CLAUDE.md rule 7). game.js may contain none at all. background.js may contain
// no more sites than the baseline recorded for the pinned Zod version: Zod's
// unused code-generation path ships there as text (it runs jitless). Changing Zod,
// or adding a site, means re-recording the baseline deliberately, in review.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OUTPUT_DIR } from "./build-output.ts";

const PATTERNS: [RegExp, string][] = [
  [/\bnew\s+Function\s*\(/g, "new Function"],
  [/\beval\s*\(/g, "eval("],
  [/\bset(?:Timeout|Interval)\s*\(\s*["'`]/g, "string-argument setTimeout/setInterval"],
];

export const codegenSites = (code: string): string[] =>
  PATTERNS.flatMap(([re, what]) => Array.from(code.matchAll(re), () => what));

type Baseline = { zodVersion: string; backgroundSites: number };
const BASELINE_FILE = new URL("./codegen-baseline.json", import.meta.url);

export const checkCodegen = (): string[] => {
  const problems: string[] = [];
  const game = codegenSites(readFileSync(join(OUTPUT_DIR, "game.js"), "utf8"));
  if (game.length > 0) problems.push(`game.js contains code generation: ${game.join(", ")}. Zod or another generator reached the game.`);

  const baseline = JSON.parse(readFileSync(BASELINE_FILE, "utf8")) as Baseline;
  const protocolPkg = JSON.parse(readFileSync(new URL("../../packages/protocol/package.json", import.meta.url), "utf8")) as {
    dependencies: Record<string, string>;
  };
  const zod = protocolPkg.dependencies["zod"];
  if (zod !== baseline.zodVersion) {
    problems.push(`Zod is ${zod}, but codegen-baseline.json was recorded for ${baseline.zodVersion}: re-record it in review.`);
  }
  const background = codegenSites(readFileSync(join(OUTPUT_DIR, "background.js"), "utf8"));
  if (background.length > baseline.backgroundSites) {
    problems.push(
      `background.js has ${background.length} code-generation sites (${background.join(", ")}), more than the ${baseline.backgroundSites} recorded for Zod ${baseline.zodVersion}.`,
    );
  }
  return problems;
};
