// Gate: no code generation in the game (extension doc, Sections 4.3 and 11.1;
// CLAUDE.md rule 7). game.js and relay.js, which run in Wikipedia pages, may
// contain none at all. background.js may contain
// no more sites than the baseline recorded for the pinned Zod version: Zod's
// unused code-generation path ships there as text (it runs jitless). Changing Zod,
// or adding a site, means re-recording the baseline deliberately, in review.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { OUTPUT_DIR } from "./build-output.ts";

// Minified code rarely spells "new Function(" literally: Zod 4.6.7's bundle has
// Function(``) (a call, without new) and `let e=Function` followed by `new e(...)`.
// So any call to the global Function, and any aliasing of Function or eval, counts.
const PATTERNS: [RegExp, string][] = [
  [/(?<![\w$.])Function\s*\(/g, "Function( or new Function("],
  [/=\s*Function\b(?!\s*\.)/g, "an alias of Function"],
  [/(?<![\w$.])eval\s*\(/g, "eval("],
  [/=\s*eval\b/g, "an alias of eval"],
  [/(?<![\w$.])set(?:Timeout|Interval)\s*\(\s*["'`]/g, "string-argument setTimeout/setInterval"],
  // The forms above skip member calls (so parser.eval(x) passes); these reach the real globals anyway.
  [/(?<![\w$.])(?:globalThis|window|self)\s*\.\s*(?:eval|Function)\s*\(/g, "eval or Function called through the global object"],
  [/\[\s*["'`](?:eval|Function)["'`]\s*\]/g, "eval or Function looked up by name"],
  [/\(\s*0\s*,\s*eval\s*\)/g, "an indirect eval, (0, eval)"],
];

export const codegenSites = (code: string): string[] =>
  PATTERNS.flatMap(([re, what]) => Array.from(code.matchAll(re), () => what));

type Baseline = { zodVersion: string; backgroundSites: number };
const BASELINE_FILE = new URL("./codegen-baseline.json", import.meta.url);

export const checkCodegen = (): string[] => {
  const problems: string[] = [];
  // Scripts that run in Wikipedia pages: none at all.
  for (const file of ["game.js", "relay.js"]) {
    const sites = codegenSites(readFileSync(join(OUTPUT_DIR, file), "utf8"));
    if (sites.length > 0) problems.push(`${file} contains code generation: ${sites.join(", ")}. Zod or another generator reached a page script.`);
  }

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
