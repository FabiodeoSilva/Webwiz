// The live Contours rig uses the same final JayFrame as the canvas.
// The wizard box remains the only source of page position and collisions.
import type { JayFrame, JayInput } from "@webwiz/render";
import { bindContours, artPerPixel } from "../../../tools/jay-art/motion-bridge/contours.mjs";
import drawing from "../../../tools/jay-art/contours/Rigs/Quarter-Coat.svg?raw";
import extras from "../../../tools/jay-art/motion-bridge/performance.svg?raw";

// Optional local 2D pose bake, from launch through recovery. No recording
// is required for a normal source checkout or fetched from a page.
const local = import.meta.glob<unknown[]>("../assets/jay/*-local.json", { eager: true, import: "default" });
const jump = local["../assets/jay/jump-local.json"];
const hasJump = jump?.length === 24;
const svgNS = "http://www.w3.org/2000/svg";

export function mountJayView(box: HTMLElement) {
  const svg = box.ownerDocument.createElementNS(svgNS, "svg");
  const rig = bindContours(svg, drawing, extras);
  svg.classList.add("jay");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("data-view", "quarter");
  svg.setAttribute("viewBox", "-473 -234 1400 1600");
  svg.style.cssText = "position:absolute;display:none;pointer-events:none;left:-700px;top:-1400px;width:1400px;height:1600px;transform-origin:700px 1400px";
  box.append(svg);
  const scale = rig.unit / artPerPixel;
  let clock = 0, flight = -1;
  return {
    destroy() { svg.remove(); },
    reset() { flight = -1; clock = 0; rig.reset(); },
    hide() { svg.style.display = "none"; flight = -1; rig.reset(); },
    draw(frame: JayFrame, input: JayInput, dt: number, w: number, h: number) {
      clock += dt;
      const { facing, offset, phase, motion } = frame;
      const air = input.contact === "air";
      // The game jumps immediately. Match the airborne section to its
      // vertical velocity, including a short jump when the key is released.
      if (motion !== "jump") flight = -1;
      else if (air && (input.vy < 0 || flight >= 0)) flight = phase <= .4
        ? Math.max(0, (phase - .175) / .225) * 9
        : 9 + Math.min(1, (phase - .4) / .39) * 8;
      else if (!air && flight >= 0) flight = Math.max(17, flight + dt * 30);
      const take = hasJump && flight >= 0 && flight < 23 ? {
        index: flight, weight: Math.min(1, (flight + 1) / 3, (23 - flight) / 5), moving: false,
      } : null;
      const above = air ? input.floor?.(0) ?? 140 : 0;
      // Ignore steep discontinuities. An unsupported ankle should never
      // be pulled down to the next paragraph as he passes a line ending.
      const ground = (dx: number) => {
        const y = input.floor?.(dx);
        return y == null || Math.abs(y - above) > 24 ? above : y;
      };
      svg.style.display = "block";
      svg.style.transform = `translate(${w / 2 + offset.x}px,${h + offset.y}px) scale(${scale * facing},${scale})`;
      rig.live({ ...frame, pageTravel: true }, clock, ground, take, jump, above);
    },
  };
}
