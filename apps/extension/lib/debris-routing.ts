// Host paint-routing policy. Only fully covered, simple, moving words enter the
// experimental raster surface. Everything else retains the existing native text
// view, including offscreen atoms (so a foreign scroll never exposes a blank body).
import { fullyCoveredDebris, type DebrisAtom, type DebrisSurface } from "@webwiz/render";
import { notePreview } from "./preview";

export const rasterDebris = (atom: DebrisAtom | null, phase: string, surface: DebrisSurface | null): atom is DebrisAtom =>
  atom !== null && phase === "flying" && surface !== null &&
  /^[A-Za-z0-9]+$/.test(atom.text) && atom.style.dir !== "rtl" &&
  fullyCoveredDebris(atom, surface);

/** Retire native views only after every requested identity was painted.
 * A thrown renderer or partial result leaves them intact for the game guard. */
export const commitDebrisPaint = <T extends { drawn: number }>(
  expected: number,
  draw: () => T,
  retire: readonly { view: { destroy(): void } | null }[],
): T => {
  notePreview("ww-preview-debris-canvas");
  const result = draw();
  if (result.drawn !== expected) throw new Error("debris frame lost a covered atom");
  for (const a of retire) {
    a.view?.destroy();
    a.view = null;
  }
  return result;
};
