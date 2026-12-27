// A toast (extension doc, Section 5.2, step 3; Section 5.10): a short message on
// the screen layer when the game can't start, for example on an edition Season 0
// doesn't cover. Its own host on <html> in a closed shadow root, text set with
// textContent, gone after `ms`, on page hide or on remove(): the page is left as
// it was, listener included.

const MAX_Z = "2147483647";

const CSS = `
:host { all: initial; }
.toast {
  position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%);
  max-width: min(420px, calc(100vw - 32px)); box-sizing: border-box;
  padding: 10px 16px; border-radius: 8px;
  background: #141a23; color: #f3eee4; border: 1px solid #c4a774;
  font: 14px/1.4 system-ui, sans-serif; text-align: center;
  box-shadow: 0 2px 12px rgba(0, 0, 0, .3);
}
`;

export type Toast = { host: HTMLElement; remove(): void };

export const showToast = (win: Window, id: string, text: string, ms: number): Toast => {
  const doc = win.document;
  const host = doc.createElement("div");
  host.id = id;
  Object.assign(host.style, { position: "fixed", inset: "0px", zIndex: MAX_Z, pointerEvents: "none", margin: "0", padding: "0", border: "0" });
  const root = host.attachShadow({ mode: "closed" });
  const style = doc.createElement("style");
  style.textContent = CSS;
  const box = doc.createElement("div");
  box.className = "toast";
  box.setAttribute("role", "status");
  box.textContent = text;
  root.append(style, box);
  doc.documentElement.appendChild(host);
  const remove = () => {
    clearTimeout(timer);
    win.removeEventListener("pagehide", remove);
    host.remove();
  };
  const timer = setTimeout(remove, ms);
  win.addEventListener("pagehide", remove);
  return { host, remove };
};
