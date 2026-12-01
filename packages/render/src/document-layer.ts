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
