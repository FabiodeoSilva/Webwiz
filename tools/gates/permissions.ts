// Gate: required permissions unchanged (ADR-014), nothing runs before a summon (ADR-005),
// nothing of ours sits at a URL a site could probe (Section 5.10).
import { readManifest } from "./build-output.ts";

const FROZEN = { permissions: ["storage", "scripting"], host_permissions: ["https://*.wikipedia.org/*"] };

const sameSet = (a: unknown, b: string[]): boolean =>
  Array.isArray(a) && a.length === b.length && b.every((x) => a.includes(x));

export const checkPermissions = (): string[] => {
  const m = readManifest();
  const problems: string[] = [];
  for (const [key, expected] of Object.entries(FROZEN)) {
    if (!sameSet(m[key], expected)) {
      problems.push(`${key} is ${JSON.stringify(m[key])}, frozen at ${JSON.stringify(expected)} (ADR-014). New access goes in optional permissions.`);
    }
  }
  if ("content_scripts" in m) problems.push("manifest has content_scripts: nothing may run until the player summons the game (ADR-005).");
  if ("web_accessible_resources" in m) problems.push("manifest has web_accessible_resources: assets ship inside game.js (Section 5.10).");
  const action = m["action"] as Record<string, unknown> | undefined;
  if (action && "default_popup" in action) problems.push("action has a popup: chrome.action.onClicked would never fire (Section 3).");
  const background = m["background"] as Record<string, unknown> | undefined;
  if (!background || typeof background["service_worker"] !== "string") problems.push("background.service_worker is missing.");
  if (m["manifest_version"] !== 3) problems.push("manifest_version must be 3.");
  return problems;
};
