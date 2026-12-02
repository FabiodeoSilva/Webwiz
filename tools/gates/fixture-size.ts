// ADR-018: test fixtures stay in the repository, gzipped, under 30 MB in total.
// Past that, moving them out (pinned release assets) is a new ADR, not a raised limit.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const FIXTURE_BUDGET_BYTES = 30 * 1024 * 1024;
const FIXTURES_DIR = fileURLToPath(new URL("../../packages/test-fixtures/", import.meta.url));

/** Bytes under a directory, skipping node_modules and the package's own code. */
export const sizeOf = (dir: string): number =>
  readdirSync(dir, { withFileTypes: true }).reduce((sum, e) => {
    if (e.name === "node_modules" || e.name === "src" || e.name === "test") return sum;
    const path = join(dir, e.name);
    return sum + (e.isDirectory() ? sizeOf(path) : statSync(path).size);
  }, 0);

export const fixtureSizeProblems = (bytes: number, budget = FIXTURE_BUDGET_BYTES): string[] =>
  bytes > budget ? [`test fixtures take ${(bytes / 1048576).toFixed(1)} MB, over the ${(budget / 1048576).toFixed(0)} MB budget (ADR-018)`] : [];

export const checkFixtureSize = (): { problems: string[]; report: string } => {
  const bytes = sizeOf(FIXTURES_DIR);
  return { problems: fixtureSizeProblems(bytes), report: `fixtures: ${(bytes / 1048576).toFixed(1)} MB of 30 MB` };
};
