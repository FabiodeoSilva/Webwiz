import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

/** The production build the gates check (`pnpm build`). */
export const OUTPUT_DIR = new URL("../../apps/extension/.output/chrome-mv3/", import.meta.url).pathname;

export const requireBuild = (): void => {
  if (!existsSync(join(OUTPUT_DIR, "manifest.json"))) {
    throw new Error(`No production build at ${OUTPUT_DIR}: run \`pnpm build\` first.`);
  }
};

export const readManifest = (): Record<string, unknown> =>
  JSON.parse(readFileSync(join(OUTPUT_DIR, "manifest.json"), "utf8")) as Record<string, unknown>;

/** Every JavaScript file in the build, as [relative path, contents]. */
export const scripts = (dir = OUTPUT_DIR, prefix = ""): [string, string][] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry): [string, string][] => {
    const rel = prefix + entry.name;
    if (entry.isDirectory()) return scripts(join(dir, entry.name), `${rel}/`);
    return /\.(m?js)$/.test(entry.name) ? [[rel, readFileSync(join(dir, entry.name), "utf8")]] : [];
  });
