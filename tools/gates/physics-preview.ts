// Gate: the physics preview ships only in preview builds (owner decision, 2026-12-22).
// Every preview module notes a "ww-preview-<kind>" marker when it runs
// (apps/extension/lib/preview.ts); the release build is the p1 preset, so no marker,
// and no lab (an Options page), may appear in it.
import { readManifest, scripts } from "./build-output.ts";

export const PREVIEW_MARKER = /ww-preview-[a-z-]+/g;

export const previewSites = (files: readonly [string, string][]): string[] =>
  files.flatMap(([file, code]) => [...new Set(code.match(PREVIEW_MARKER) ?? [])].map((m) => `${file} carries the physics preview module "${m}"`));

export const labSites = (manifest: Record<string, unknown>): string[] =>
  ["options_ui", "options_page"].filter((k) => k in manifest).map((k) => `manifest has ${k}: the physics lab ships only in preview playtest builds`);

export const checkPhysicsPreview = (): string[] => [...previewSites(scripts()), ...labSites(readManifest())];
