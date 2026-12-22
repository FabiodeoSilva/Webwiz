// Physics preview markers (owner decision, 2026-12-22). Each preview module notes its
// marker when its code runs; the markers are string literals, so a p1 build that still
// carries a preview module's code carries its marker, and the release-marker gate
// (tools/gates/physics-preview.ts) fails it.
const seen = new Set<string>();

/** Note that a preview module ran (its marker starts with "ww-preview-"). */
export const notePreview = (marker: `ww-preview-${string}`): void => {
  seen.add(marker);
};

/** The preview modules that ran in this game, sorted: always empty in a p1 build. */
export const previewModules = (): string[] => [...seen].sort();
