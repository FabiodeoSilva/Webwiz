// P4 image material. Use the same CSS-pixel area and density as the
// Planck wrapper, never natural image dimensions, bytes or file type.
import { IMAGE_MATERIAL } from "@webwiz/content";
import { PX_PER_M } from "@webwiz/sim";

export const imageMassKg = (box: { w: number; h: number }, density: number): number => {
  if (!(Number.isFinite(box.w) && Number.isFinite(box.h) && Number.isFinite(density) && box.w > 0 && box.h > 0 && density > 0)) return Infinity;
  return box.w * box.h * density / (PX_PER_M * PX_PER_M);
};
export const imageLiftable = (massKg: number): boolean =>
  Number.isFinite(massKg) && massKg > 0 && massKg <= IMAGE_MATERIAL.carryLimitKg;

/** Equal maximum launch energy above the light-image threshold. Light images
 * keep the usual throw speed; larger images are slower but deliver more momentum. */
export const imageThrowFactor = (massKg: number): number =>
  Number.isFinite(massKg) && massKg > 0 ? Math.min(1, Math.sqrt(IMAGE_MATERIAL.fullThrowSpeedKg / massKg)) : 0;
