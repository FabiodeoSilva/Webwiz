// The playtest zip: a build without test hooks, labeled so the owner can tell builds
// apart on chrome://extensions (manifest `version_name`), e.g. "0.4.0 · M2 g4 · cad01ea · 2026-12-11".
// Usage: pnpm zip:playtest [name]   (name defaults to "playtest"; the zip lands in .output/)
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync } from "node:fs";

const name = process.argv[2] ?? "playtest";
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
const dirty = execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim() ? "+" : "";
const day = new Date().toISOString().slice(0, 10);
// The physics preset (wxt.config.ts): p1, what players get, unless WEBWIZ_PHYSICS=preview.
const preset = process.env.WEBWIZ_PHYSICS ?? "p1";
const label = `${version} · ${name} · ${preset} · ${commit}${dirty} · ${day}`;

execFileSync("pnpm", ["build:playtest"], { stdio: "inherit", env: { ...process.env, WEBWIZ_BUILD_LABEL: label } });
const out = ".output/chrome-mv3-playtest";
if (readFileSync(`${out}/background.js`, "utf8").includes("__webwizE2E")) throw new Error("test hooks in a playtest build");
const manifest = JSON.parse(readFileSync(`${out}/manifest.json`, "utf8"));
if (manifest.version_name !== label) throw new Error(`manifest label is ${manifest.version_name}, expected ${label}`);
const zip = `webwiz-${name.replace(/[^A-Za-z0-9.-]+/g, "-")}-${preset}-${commit}.zip`;
rmSync(`.output/${zip}`, { force: true });
execFileSync("zip", ["-qr", `../${zip}`, "."], { cwd: out, stdio: "inherit" });
console.log(`.output/${zip}  (${label})`);
