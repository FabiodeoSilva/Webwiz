// ADR-019 (amendment 3): where the game reads the viewport and scrolls the camera.
//
// A ResizeObserver's callback runs inside the browser's frame, after layout and
// before paint: layout is clean there, so reading the scroll position and size and
// calling scrollTo force nothing. The callback needs a size change to run, so the
// probe keeps a 1 px sentinel in our closed shadow root, inside a 4 px box under
// `contain: strict` (its layout is that box's alone), and the frame callback toggles
// its width when the game wants a read or has a scroll waiting.
//
// The sentinel is toggled only from the frame callback, never from inside the
// observer's callback: a size change there would ask the browser for another
// observation in the same frame, and the browser reports a "ResizeObserver loop"
// error to the page's window.

export type ViewportProbe = {
  /** From the frame callback: run `onLaidOut` once this frame, after layout. Idempotent within a frame. */
  request(): void;
  destroy(): void;
};

/** The probe's box, px: its own layout root. End-to-end measurements find its layouts by this size. */
export const PROBE_BOX_PX = 4;

export const createViewportProbe = (o: {
  root: ShadowRoot;
  doc: Document;
  ResizeObserver: typeof ResizeObserver;
  /** After layout, before paint, in the frame a request was made. */
  onLaidOut: () => void;
}): ViewportProbe => {
  const box = o.doc.createElement("div");
  box.setAttribute("aria-hidden", "true");
  Object.assign(box.style, {
    position: "absolute",
    left: "0px",
    top: "0px",
    width: `${PROBE_BOX_PX}px`,
    height: `${PROBE_BOX_PX}px`,
    contain: "strict",
    visibility: "hidden",
    pointerEvents: "none",
  });
  const sentinel = o.doc.createElement("div");
  Object.assign(sentinel.style, { width: "1px", height: "1px" });
  box.appendChild(sentinel);
  o.root.appendChild(box);

  let wide = false;
  let armed = false;
  let inCallback = false;
  let destroyed = false;
  const observer = new o.ResizeObserver(() => {
    // The first observation (on observe) comes unasked: nothing to do.
    if (destroyed || !armed) return;
    armed = false;
    inCallback = true;
    try {
      o.onLaidOut();
    } finally {
      inCallback = false;
    }
  });
  observer.observe(sentinel);

  return {
    request() {
      if (destroyed) return;
      if (inCallback) throw new Error("viewport probe: toggled inside the observer's callback");
      if (armed) return;
      armed = true;
      wide = !wide;
      sentinel.style.width = wide ? "2px" : "1px";
    },
    destroy() {
      if (destroyed) return;
      destroyed = true;
      armed = false;
      observer.disconnect();
      box.remove();
    },
  };
};
