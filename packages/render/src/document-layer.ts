// The document layer (ADR-007; extension doc, Section 5.10): one transparent host
// on <html>, the size of the whole document, so the browser scrolls it natively
// with the article. Its contents live in a closed shadow root, styled by a <style>
// inside it. It never catches clicks and screen readers skip it.

const MAX_Z = "2147483647";

const CSS = `
:host { all: initial; }
.wizard {
  position: absolute; top: 0; left: 0;
  width: 18px; height: 44px;
  will-change: transform;
  background: #4b3f9e;
  border-radius: 6px 6px 3px 3px;
  box-shadow: 0 0 0 2px #f5d76e;
}
.wizard::before {
  content: ""; position: absolute; left: -5px; top: -18px;
  border-left: 14px solid transparent; border-right: 14px solid transparent;
  border-bottom: 20px solid #2c2466;
}
/* B2-06: hanging from a ledge, both arms up to its top; climbing, one arm up and the body tucked. */
.wizard.hanging, .wizard.climbing { border-radius: 3px 3px 6px 6px; }
.wizard.hanging::after, .wizard.climbing::after {
  content: ""; position: absolute; top: -4px; left: -4px; width: 20px; height: 14px;
  border-left: 3px solid #4b3f9e; border-right: 3px solid #4b3f9e; border-top: 3px solid #f5d76e;
}
.wizard.hanging::before { top: -10px; }
.wizard.climbing::after { border-left-color: transparent; }
.wizard.climbing { transform-origin: 50% 100%; }
/* B4: crouched, the hat sits lower; sliding, he leans back with a streak behind. */
.wizard.crouching::before, .wizard.sliding::before { top: -12px; }
.wizard.sliding { border-radius: 10px 4px 3px 3px; }
.wizard.sliding::after {
  content: ""; position: absolute; bottom: 2px; right: 100%; width: 22px; height: 3px;
  background: linear-gradient(to left, #f5d76e, transparent);
}
/* Jay drawn: the box is only where he is; the canvas inside it is what shows. */
.wizard.has-jay { background: none; box-shadow: none; border-radius: 0; }
.wizard.has-jay::before, .wizard.has-jay::after { display: none; }
.jay { position: absolute; pointer-events: none; }
.remote {
  position: absolute; top: 0; left: 0;
  will-change: transform;
  border-radius: 6px 6px 3px 3px;
  opacity: 0.45;
}
.remote.echo { background: #6aa9b8; box-shadow: 0 0 0 2px #e8f4f7; outline: 1px dashed #2f6f7e; outline-offset: 2px; }
.remote.live { background: #4b3f9e; box-shadow: 0 0 0 2px #f5d76e; }
.remote::after {
  content: attr(data-label); position: absolute; left: 50%; bottom: calc(100% + 8px);
  transform: translateX(-50%); white-space: nowrap;
  font: 600 11px/1.4 system-ui, sans-serif; color: #1d4a55;
  background: rgba(255, 255, 255, 0.85); border-radius: 3px; padding: 0 4px;
}
.echo-prop {
  position: absolute; top: 0; left: 0; max-width: 16em; overflow: hidden;
  white-space: nowrap; text-overflow: ellipsis; will-change: transform;
  font: 12px/1.3 system-ui, sans-serif; color: #1d4a55;
  background: rgba(232, 244, 247, 0.7); border: 1px dashed #2f6f7e; border-radius: 3px; padding: 0 3px;
  opacity: 0.6;
}
`;

export type DocumentLayer = {
  host: HTMLElement;
  root: ShadowRoot;
  /** Matches the host to the document's scroll size; call when that changes. */
  resize(): void;
  destroy(): void;
};

export const createDocumentLayer = (doc: Document, id: string): DocumentLayer => {
  const host = doc.createElement("div");
  host.id = id;
  host.setAttribute("aria-hidden", "true");
  Object.assign(host.style, {
    position: "absolute",
    top: "0px",
    left: "0px",
    zIndex: MAX_Z,
    pointerEvents: "none",
    contain: "layout style",
    margin: "0",
    padding: "0",
    border: "0",
    // Clip our contents to the layer, so nothing we draw can widen the page.
    overflow: "hidden",
  });
  const root = host.attachShadow({ mode: "closed" });
  const style = doc.createElement("style");
  style.textContent = CSS;
  root.appendChild(style);

  // Measure the page without us: the host is part of <html>, so its own size
  // would count in scrollWidth/scrollHeight and it could grow but never shrink.
  const resize = () => {
    const el = doc.documentElement;
    host.style.width = "0px";
    host.style.height = "0px";
    const width = el.scrollWidth;
    const height = el.scrollHeight;
    host.style.width = `${width}px`;
    host.style.height = `${height}px`;
  };
  resize();
  doc.documentElement.appendChild(host);

  return {
    host,
    root,
    resize,
    destroy: () => host.remove(),
  };
};
