// Props drawn from their snapshots, and the click-catchers over holes (extension
// doc, Section 5.8; ADR-008, ADR-023). One drawing path: a prop is our own element, styled by
// our stylesheet with the page's body font and text and link colors (sampled once
// per page) or, for text, its source's own font and color; filled with textContent,
// and selectable. No page HTML ever enters the layer. Images
// use an <img> on Wikimedia's own media hosts only (upload. and thumb.wikimedia.org).
import type { DocumentLayer } from "./document-layer.js";

export type PropRole = "h2" | "h3" | "body" | "link" | "crate";

/** A text prop's own look (ADR-023, decision 6), already checked to be a closed, safe record. */
export type PropTextStyle = { family: string; sizePx: number; weight: number; italic: boolean; color: string; dir?: "rtl" };
/** What a prop looks like: its snapshot, in px for this page. */
export type PropLook = { role: PropRole; text?: string; imageSrc?: string; imageCrop?: { u: number; v: number; du: number; dv: number }; style?: PropTextStyle; w: number; h: number };
export type PageLook = { font: string; text: string; link: string; emPx: number };
export type PageBox = { x: number; y: number; w: number; h: number };

/** How props look, shared with the bag's cells (M2 S2). */
export const PROP_CSS = `
.prop {
  position: absolute; top: 0; left: 0; box-sizing: border-box;
  will-change: transform; white-space: nowrap; overflow: hidden;
  font-family: var(--ww-font); color: var(--ww-text); font-size: var(--ww-em);
  line-height: 1; display: flex; align-items: center; justify-content: center;
}
.prop.h2 { font-size: calc(var(--ww-em) * 1.5); font-family: Georgia, "Linux Libertine", serif; }
.prop.h3 { font-size: calc(var(--ww-em) * 1.2); font-weight: bold; }
.prop.link { color: var(--ww-link); }
.prop img { width: 100%; height: 100%; display: block; }
.prop.text { pointer-events: auto; user-select: text; -webkit-user-select: text; cursor: text; }
`;

const CSS = `${PROP_CSS}
.catcher { position: absolute; top: 0; left: 0; background: transparent; pointer-events: auto; }
`;

const styled = new WeakSet<ShadowRoot>();
const ensureStyle = (layer: DocumentLayer) => {
  if (styled.has(layer.root)) return;
  const style = layer.root.ownerDocument.createElement("style");
  style.textContent = CSS;
  layer.root.appendChild(style);
  styled.add(layer.root);
};

/** The page's body font and colors, sampled once per page, as the props' style. */
export const setPageLook = (layer: DocumentLayer, look: PageLook): void => {
  ensureStyle(layer);
  const s = layer.host.style;
  s.setProperty("--ww-font", look.font);
  s.setProperty("--ww-text", look.text);
  s.setProperty("--ww-link", look.link);
  s.setProperty("--ww-em", `${look.emPx}px`);
};

/** Wikimedia's own media hosts: originals on upload., article thumbnails on thumb. (CLAUDE.md Rule 12). */
export const IMAGE_HOSTS: readonly string[] = ["upload.wikimedia.org", "thumb.wikimedia.org"];

export const isImageUrl = (src: string): boolean => {
  try {
    const u = new URL(src);
    return u.protocol === "https:" && IMAGE_HOSTS.includes(u.host);
  } catch {
    return false;
  }
};

export type PropView = { el: HTMLElement; moveTo(cx: number, cy: number, angle: number): void; destroy(): void };

/**
 * Draws a look into `el`: our own element, filled with textContent or a Wikimedia
 * <img>. The bag's cells draw with it too (M2 S2), so an item looks the same there.
 */
export const drawLook = (el: HTMLElement, look: PropLook): void => {
  const doc = el.ownerDocument;
  el.className = `prop ${look.role}`;
  el.style.width = `${look.w}px`;
  el.style.height = `${look.h}px`;
  if (look.imageSrc !== undefined) {
    if (!isImageUrl(look.imageSrc)) throw new Error("drawLook: images load from Wikimedia's media hosts only");
    const img = doc.createElement("img");
    img.alt = "";
    img.src = look.imageSrc;
    if (look.imageCrop) {
      const { u, v, du, dv } = look.imageCrop;
      if (![u,v,du,dv].every(Number.isFinite) || u < 0 || v < 0 || du <= 0 || dv <= 0 || u + du > 1.000001 || v + dv > 1.000001) throw new Error("drawLook: invalid image crop");
      Object.assign(img.style, { position: "absolute", maxWidth: "none", maxHeight: "none", width: `${look.w / du}px`, height: `${look.h / dv}px`, left: `${-u * look.w / du}px`, top: `${-v * look.h / dv}px` });
    }
    el.appendChild(img);
  } else {
    // Text props draw selectable text (ADR-023, decision 6): the layer stays click-through everywhere else.
    el.classList.add("text");
    el.textContent = look.text ?? "";
    if (look.style) {
      const s = el.style;
      s.setProperty("font-family", look.style.family);
      s.setProperty("font-size", `${look.style.sizePx}px`);
      s.setProperty("font-weight", String(look.style.weight));
      s.setProperty("font-style", look.style.italic ? "italic" : "normal");
      s.setProperty("color", look.style.color);
      if (look.style.dir === "rtl") el.dir = "rtl"; // the source's direction (ADR-024, decision 7)
    }
  }
};

/** A prop drawn from its snapshot; positioned by its centre, document px. */
export const createPropView = (layer: DocumentLayer, look: PropLook): PropView => {
  ensureStyle(layer);
  const el = layer.root.ownerDocument.createElement("div");
  drawLook(el, look);
  layer.root.appendChild(el);
  return {
    el,
    moveTo(cx, cy, angle) {
      el.style.transform = `translate3d(${cx - look.w / 2}px, ${cy - look.h / 2}px, 0px) rotate(${angle}rad)`;
    },
    destroy: () => el.remove(),
  };
};

export type HoleCatcher = { el: HTMLElement; moveTo(box: PageBox): void; destroy(): void };

/**
 * A transparent catcher over a hole (ADR-023, decision 2): it takes the clicks there,
 * so the invisible link isn't followed and the invisible text isn't selected.
 */
export const createHoleCatcher = (layer: DocumentLayer, box: PageBox): HoleCatcher => {
  ensureStyle(layer);
  const el = layer.root.ownerDocument.createElement("div");
  el.className = "catcher";
  layer.root.appendChild(el);
  const moveTo = (b: PageBox) => {
    el.style.width = `${b.w}px`;
    el.style.height = `${b.h}px`;
    el.style.transform = `translate3d(${b.x}px, ${b.y}px, 0px)`;
  };
  moveTo(box);
  return { el, moveTo, destroy: () => el.remove() };
};

/**
 * B4's one-element-per-body variant (the architect's 2026-12-24 request): one text atom of
 * a body, where it sits in the body (its centre, unrotated, relative to the body's centre,
 * px). `join` names what it may merge with: atoms with the same join, the same style and
 * the same line, side by side, are drawn as one run. No join: drawn on its own.
 */
export type PieceAtom = { text: string; style?: PropTextStyle; x: number; y: number; w: number; h: number; join?: string };
/** One drawn run: the atoms it holds (by index), their text in order, and its box in the body. */
export type PieceRun = { members: number[]; text: string; style?: PropTextStyle; x: number; y: number; w: number; h: number };

/** Two boxes count as one line, and as side by side, within this many px. */
export const RUN_SLACK_PX = 1;

const sameStyle = (a?: PropTextStyle, b?: PropTextStyle) =>
  a === b || (a !== undefined && b !== undefined && a.family === b.family && a.sizePx === b.sizePx && a.weight === b.weight && a.italic === b.italic && a.color === b.color && a.dir === b.dir);

/**
 * The fewest runs a body's atoms draw as: left to right, an atom joins the run before it
 * when they share a join, a style and a line and touch. Right-to-left text never merges
 * (its order on screen isn't its order in the string). Pure: no DOM.
 */
export const pieceRuns = (atoms: readonly PieceAtom[]): PieceRun[] => {
  const order = atoms.map((_, i) => i).sort((i, j) => atoms[i]!.x - atoms[j]!.x || atoms[i]!.y - atoms[j]!.y);
  const runs: PieceRun[] = [];
  for (const i of order) {
    const a = atoms[i]!;
    const last = runs.at(-1);
    const prev = last ? atoms[last.members.at(-1)!]! : undefined;
    const joins = last && prev && a.join !== undefined && prev.join === a.join && a.style?.dir !== "rtl" && sameStyle(a.style, prev.style) &&
      Math.abs(a.y - prev.y) <= RUN_SLACK_PX && Math.abs(a.h - prev.h) <= RUN_SLACK_PX &&
      Math.abs((prev.x + prev.w / 2) - (a.x - a.w / 2)) <= RUN_SLACK_PX;
    if (joins) {
      const left = last.x - last.w / 2, right = a.x + a.w / 2;
      last.members.push(i);
      last.text += a.text;
      last.w = right - left;
      last.x = (left + right) / 2;
    } else {
      runs.push({ members: [i], text: a.text, ...(a.style ? { style: a.style } : {}), x: a.x, y: a.y, w: a.w, h: a.h });
    }
  }
  return runs;
};

/**
 * A whole body drawn as one element: one run is one text element; more runs sit inside
 * one positioned element of the body's own. Moved by one transform per frame, wherever
 * its atoms are; a body that splits is drawn anew as two.
 */
export const createPieceView = (layer: DocumentLayer, runs: readonly PieceRun[], role: PropRole): PropView => {
  ensureStyle(layer);
  if (runs.length === 0) throw new Error("createPieceView: a body with no runs");
  const doc = layer.root.ownerDocument;
  const look = (r: PieceRun): PropLook => ({ role, text: r.text, ...(r.style ? { style: r.style } : {}), w: r.w, h: r.h });
  if (runs.length === 1) {
    const r = runs[0]!;
    const view = createPropView(layer, look(r));
    return {
      el: view.el,
      // The run's centre turns with the body about the body's centre.
      moveTo: (cx, cy, angle) => view.moveTo(cx + r.x * Math.cos(angle) - r.y * Math.sin(angle), cy + r.x * Math.sin(angle) + r.y * Math.cos(angle), angle),
      destroy: view.destroy,
    };
  }
  const el = doc.createElement("div");
  el.className = "piece-body";
  Object.assign(el.style, { position: "absolute", top: "0px", left: "0px", width: "0px", height: "0px", overflow: "visible", willChange: "transform", pointerEvents: "none" });
  for (const r of runs) {
    const child = doc.createElement("div");
    drawLook(child, look(r));
    child.style.transform = `translate(${r.x - r.w / 2}px, ${r.y - r.h / 2}px)`;
    el.appendChild(child);
  }
  layer.root.appendChild(el);
  return {
    el,
    moveTo(cx, cy, angle) {
      el.style.transform = `translate3d(${cx}px, ${cy}px, 0px) rotate(${angle}rad)`;
    },
    destroy: () => el.remove(),
  };
};
