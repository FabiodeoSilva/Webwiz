// The screen layer (ADR-007; extension doc, Section 5.10): one host on <html>,
// pinned to the screen, in a closed shadow root. For now it holds the arrow that
// points to the wizard while the camera is detached; the HUD, pause menu, toasts
// and the input catcher join it later. It never catches clicks, and its
// decorative parts are hidden from screen readers.

const MAX_Z = "2147483647";

const CSS = `
:host { all: initial; }
.arrow {
  position: absolute; top: 0; left: 0;
  width: 0; height: 0;
  border-top: 10px solid transparent; border-bottom: 10px solid transparent;
  border-left: 18px solid #4b3f9e;
  filter: drop-shadow(0 0 2px #f5d76e);
  will-change: transform;
}
.arrow[hidden] { display: none; }
`;

export type ScreenLayer = {
  host: HTMLElement;
  root: ShadowRoot;
  /** Points to the wizard from the screen edge; null hides the arrow. */
  pointTo(arrow: { x: number; y: number; angle: number } | null): void;
  destroy(): void;
};

export const createScreenLayer = (doc: Document, id: string): ScreenLayer => {
  const host = doc.createElement("div");
  host.id = id;
  Object.assign(host.style, {
    position: "fixed",
    inset: "0px",
    zIndex: MAX_Z,
    pointerEvents: "none",
    margin: "0",
    padding: "0",
    border: "0",
    overflow: "hidden",
    contain: "strict",
  });
  const root = host.attachShadow({ mode: "closed" });
  const style = doc.createElement("style");
  style.textContent = CSS;
  root.appendChild(style);
  const arrow = doc.createElement("div");
  arrow.className = "arrow";
  arrow.setAttribute("aria-hidden", "true");
  arrow.hidden = true;
  root.appendChild(arrow);
  doc.documentElement.appendChild(host);

  // The last transform written, compared as written: the browser reads it back
  // rounded (rotate(0.463648rad)), so comparing with the style would always differ.
  let transform = "";

  return {
    host,
    root,
    pointTo: (to) => {
      // Written only when it changes: the camera calls this every frame, and every
      // attribute or style write invalidates style for the next layout read.
      const hidden = to === null;
      if (arrow.hidden !== hidden) arrow.hidden = hidden;
      if (to) {
        const next = `translate3d(${to.x - 9}px, ${to.y - 10}px, 0px) rotate(${to.angle}rad)`;
        if (next !== transform) {
          transform = next;
          arrow.style.transform = next;
        }
      }
    },
    destroy: () => host.remove(),
  };
};
