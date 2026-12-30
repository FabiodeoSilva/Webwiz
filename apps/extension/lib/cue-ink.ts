// What the grab cue's lift looks need to redraw a word in our layer (owner, 2026-12-30):
// its text as the page shows it, its font and colour, and the paper behind it, from
// computed styles. Read in the task after the frame, with the preview's hit tests; never
// the page's HTML (rule 1), and nothing on the page changes.
import { pageElementAt, type GrabTarget } from "@webwiz/adapters";
import type { CueInk } from "@webwiz/render";

const clear = (c: string) => c === "" || c === "transparent" || /^rgba\([^)]*,\s*0(?:\.0+)?\)$/.test(c);

/** The first opaque background at or above `el`; the page's white if none is set. */
export const paperOf = (win: Window, el: Element | null): string => {
  for (let e = el; e; e = e.parentElement) {
    const c = win.getComputedStyle(e).backgroundColor;
    if (!clear(c)) return c;
  }
  return "rgb(255, 255, 255)";
};

/** The ink of a text target (null for an image): the style of the innermost page element under the word's centre. */
export const inkOf = (doc: Document, target: GrabTarget): CueInk | undefined => {
  const win = doc.defaultView;
  if (!win || typeof target.text !== "string" || !target.text.trim()) return undefined;
  const cx = target.box.x + target.box.w / 2 - win.scrollX, cy = target.box.y + target.box.h / 2 - win.scrollY;
  const hit = pageElementAt(doc, cx, cy);
  const el = hit && target.el.contains(hit) ? hit : target.el;
  const cs = win.getComputedStyle(el);
  return {
    text: target.text,
    font: `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`,
    color: cs.color,
    paper: paperOf(win, el),
  };
};
