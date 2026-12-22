// Runs the build-output CI gates against the production build (`pnpm gates`).
// The other gates run as tests: import rules (`pnpm lint`), normalization goldens,
// telemetry and page-action safety (`pnpm test`), and zero idle cost, restore,
// frame budget and latency (`pnpm test:e2e`). See the extension doc, Section 11.1.
import { requireBuild } from "./build-output.ts";
import { checkBundleSize } from "./bundle-size.ts";
import { checkCodegen } from "./codegen.ts";
import { checkEndpoint } from "./endpoint.ts";
import { checkFixtureSize } from "./fixture-size.ts";
import { checkPermissions } from "./permissions.ts";
import { checkPhysicsPreview } from "./physics-preview.ts";
import { checkPlaytestTools } from "./playtest-tools.ts";
import { checkRemoteCode } from "./remote-code.ts";
import { checkShortcut } from "./shortcut.ts";

requireBuild();
const size = checkBundleSize();
const fixtures = checkFixtureSize();
const results: [string, string[]][] = [
  ["Permissions", checkPermissions()],
  ["Default shortcut", checkShortcut()],
  ["Bundle budget", size.problems],
  ["No WebAssembly or remote code", checkRemoteCode()],
  ["No code generation in the game", checkCodegen()],
  ["No playtest tools in production", checkPlaytestTools()],
  ["No physics preview in production", checkPhysicsPreview()],
  ["Telemetry endpoint empty", checkEndpoint()],
  ["Fixture size", fixtures.problems],
];

let failed = false;
for (const [gate, problems] of results) {
  console.log(`${problems.length === 0 ? "PASS" : "FAIL"}  ${gate}`);
  for (const p of problems) console.log(`      ${p}`);
  failed ||= problems.length > 0;
}
console.log(`      (${size.report}; ${fixtures.report})`);
if (failed) process.exit(1);
