import type { JayFrame } from "../../../packages/render/src/jay/driver.js";

export const artPerPixel: number;
export function bindContours(svg: SVGElement, source: string, extras: string): {
  unit: number;
  reset(): void;
  live(frame: JayFrame & { pageTravel?: boolean }, clock: number, floor: (dx: number) => number,
    take?: { index: number; weight: number; moving: boolean } | null, track?: unknown[], height?: number): void;
};
