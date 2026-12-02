// The level inspector (S1 playtest build only; extension doc, Section 16.1):
// draws the level in play over the article, so a playtester can see what the
// scan made of the page: line platforms, block tops and solids. One svg with a
// path per kind, so it stays within the document layer's element budget
// (Section 9) however many platforms there are. Never in the production build.
import type { LevelInput } from "@webwiz/sim";

const SVG = "http://www.w3.org/2000/svg";
const CSS = `
.ww-level-inspector { position: absolute; top: 0; left: 0; pointer-events: none; }
.ww-level-inspector .lines { stroke: #2b8a3e; stroke-width: 2; fill: none; opacity: 0.8; }
.ww-level-inspector .tops { stroke: #1971c2; stroke-width: 3; fill: none; opacity: 0.8; }
.ww-level-inspector .solids { stroke: #c92a2a; stroke-width: 2; fill: #c92a2a; fill-opacity: 0.08; }
`;

const round = (v: number) => Math.round(v * 10) / 10;

export type LevelInspector = {
  toggle(): void;
  /** Redraws from the level in play (after a rescan or a preset switch). */
  refresh(): void;
  readonly visible: boolean;
  destroy(): void;
};

export const createLevelInspector = (root: ShadowRoot, level: () => LevelInput): LevelInspector => {
  const doc = root.ownerDocument;
  let svg: SVGSVGElement | null = null;
  const style = doc.createElement("style");
  style.textContent = CSS;

  const path = (cls: string, d: string) => {
    const p = doc.createElementNS(SVG, "path");
    p.setAttribute("class", cls);
    p.setAttribute("d", d);
    return p;
  };

  const draw = () => {
    if (!svg) return;
    const l = level();
    svg.setAttribute("width", String(Math.round(l.width)));
    svg.setAttribute("height", String(Math.round(l.height)));
    const lines = l.platforms.filter((p) => p.kind === "line").map((p) => `M${round(p.x0)} ${round(p.y)}H${round(p.x1)}`).join("");
    const tops = l.platforms.filter((p) => p.kind === "block-top").map((p) => `M${round(p.x0)} ${round(p.y)}H${round(p.x1)}`).join("");
    const solids = l.solids.map((s) => `M${round(s.x)} ${round(s.y)}h${round(s.w)}v${round(s.h)}h${-round(s.w)}z`).join("");
    svg.replaceChildren(path("lines", lines), path("tops", tops), path("solids", solids));
  };

  const hide = () => {
    svg?.remove();
    style.remove();
    svg = null;
  };

  return {
    toggle() {
      if (svg) return hide();
      svg = doc.createElementNS(SVG, "svg") as SVGSVGElement;
      svg.setAttribute("class", "ww-level-inspector");
      svg.setAttribute("aria-hidden", "true");
      root.append(style, svg);
      draw();
    },
    refresh: draw,
    get visible() {
      return svg !== null;
    },
    destroy: hide,
  };
};
