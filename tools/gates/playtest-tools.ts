// The S1 playtest tools (tuning panel, level inspector) ship only in the playtest
// build (owner decision D2). Each tool's root class name is its marker: neither may
// appear anywhere in the production build.
import { scripts } from "./build-output.ts";

export const PLAYTEST_MARKERS = ["ww-tuning", "ww-level-inspector"] as const;

export const playtestToolSites = (files: readonly [string, string][]): string[] =>
  files.flatMap(([file, code]) => PLAYTEST_MARKERS.filter((m) => code.includes(m)).map((m) => `${file} contains the playtest tool "${m}"`));

export const checkPlaytestTools = (): string[] => playtestToolSites(scripts());
