// Props drawn from their snapshots, and the "missing" placeholder (extension doc,
// Section 5.8; ADR-008). One drawing path: a prop is our own element, styled by
// our stylesheet with the page's body font and text and link colors (sampled once
// per page), filled with textContent; no page HTML ever enters the layer. Images
// use an <img> on upload.wikimedia.org only.
import type { DocumentLayer } from "./document-layer.js";

export type PropRole = "h2" | "h3" | "body" | "link" | "crate";

/** What a prop looks like: its snapshot, in px for this page. */
export type PropLook = { role: PropRole; text?: string; imageSrc?: string; w: number; h: number };
export type PageLook = { font: string; text: string; link: string; emPx: number };
export type PageBox = { x: number; y: number; w: number; h: number };

const CSS = `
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
.missing {
  position: absolute; top: 0; left: 0; box-sizing: border-box;
  background: repeating-linear-gradient(135deg, #2c2466 0 6px, #4b3f9e 6px 12px);
  outline: 2px dashed #f5d76e; outline-offset: -2px;
  animation: ww-static 0.6s steps(3) infinite;
}
@keyframes ww-static { 50% { filter: brightness(1.25); } }
@media (prefers-reduced-motion: reduce) { .missing { animation: none; } }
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

const isUploadUrl = (src: string): boolean => {
  try {
    const u = new URL(src);
    return u.protocol === "https:" && u.host === "upload.wikimedia.org";
  } catch {
    return false;
  }
};

export type PropView = { el: HTMLElement; moveTo(cx: number, cy: number, angle: number): void; destroy(): void };

/** A prop drawn from its snapshot; positioned by its centre, document px. */
export const createPropView = (layer: DocumentLayer, look: PropLook): PropView => {
  ensureStyle(layer);
  const doc = layer.root.ownerDocument;
  const el = doc.createElement("div");
  el.className = `prop ${look.role}`;
  el.style.width = `${look.w}px`;
  el.style.height = `${look.h}px`;
  if (look.imageSrc !== undefined) {
    if (!isUploadUrl(look.imageSrc)) throw new Error("createPropView: images load from upload.wikimedia.org only");
    const img = doc.createElement("img");
    img.alt = "";
    img.src = look.imageSrc;
    el.appendChild(img);
  } else {
    el.textContent = look.text ?? "";
  }
  layer.root.appendChild(el);
  return {
    el,
    moveTo(cx, cy, angle) {
      el.style.transform = `translate3d(${cx - look.w / 2}px, ${cy - look.h / 2}px, 0px) rotate(${angle}rad)`;
    },
    destroy: () => el.remove(),
  };
};

export type Placeholder = { el: HTMLElement; moveTo(box: PageBox): void; destroy(): void };

/** The opaque "missing" placeholder over a taken element's spot: it reads as "this was taken". */
export const createPlaceholder = (layer: DocumentLayer, box: PageBox): Placeholder => {
  ensureStyle(layer);
  const el = layer.root.ownerDocument.createElement("div");
  el.className = "missing";
  layer.root.appendChild(el);
  const moveTo = (b: PageBox) => {
    el.style.width = `${b.w}px`;
    el.style.height = `${b.h}px`;
    el.style.transform = `translate3d(${b.x}px, ${b.y}px, 0px)`;
  };
  moveTo(box);
  return { el, moveTo, destroy: () => el.remove() };
};
