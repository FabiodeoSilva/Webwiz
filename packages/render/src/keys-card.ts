// The keys card (ADR-025, decision 1): every key and what it does, opened and
// closed with K while playing, without pausing. A small hint in the top right
// corner says which key opens it. Every string arrives already localized
// (rule 14) and is set with textContent.
import type { ScreenLayer } from "./screen-layer.js";

const CSS = `
.keys-hint {
  position: absolute; right: 16px; top: 16px;
  padding: 2px 8px; border-radius: 6px;
  background: rgba(43, 36, 96, .75); color: #fff; border: 1px solid rgba(245, 215, 110, .6);
  font: 12px/1.4 system-ui, sans-serif; pointer-events: none;
}
.keys-card {
  position: absolute; right: 16px; top: 44px; width: min(380px, calc(100vw - 32px));
  max-height: calc(100vh - 60px); overflow: auto;
  padding: 12px 14px; border-radius: 8px; box-sizing: border-box;
  background: rgba(43, 36, 96, .95); color: #fff; border: 1px solid #f5d76e;
  font: 13px/1.4 system-ui, sans-serif; box-shadow: 0 2px 12px rgba(0, 0, 0, .3);
  pointer-events: none;
}
.keys-card h2 { margin: 0 0 8px; font-size: 14px; color: #f5d76e; }
.keys-card dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 3px 12px; }
.keys-card dt { font-family: ui-monospace, monospace; color: #f5d76e; white-space: nowrap; }
.keys-card dd { margin: 0; }
[hidden] { display: none !important; }
`;

export type KeysCardText = {
  /** The corner hint, e.g. "K: controls". */
  hint: string;
  title: string;
  /** [what it does, its keys], in the order shown. */
  rows: readonly (readonly [string, string])[];
};

export type KeysCard = {
  /** Opens the card, or closes it. */
  toggle(): void;
  shown(): boolean;
  destroy(): void;
};

export const createKeysCard = (screen: ScreenLayer, text: KeysCardText): KeysCard => {
  const doc = screen.root.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = CSS;
  const hint = doc.createElement("div");
  hint.className = "keys-hint";
  hint.textContent = text.hint;
  const card = doc.createElement("section");
  card.className = "keys-card";
  card.hidden = true;
  const title = doc.createElement("h2");
  title.textContent = text.title;
  const list = doc.createElement("dl");
  for (const [what, keys] of text.rows) {
    const dt = doc.createElement("dt");
    dt.textContent = keys;
    const dd = doc.createElement("dd");
    dd.textContent = what;
    list.append(dt, dd);
  }
  card.append(title, list);
  screen.root.append(style, hint, card);
  return {
    toggle() {
      card.hidden = !card.hidden;
      hint.hidden = !card.hidden; // the card's own title says how to close it
    },
    shown: () => !card.hidden,
    destroy() {
      for (const el of [style, hint, card]) el.remove();
    },
  };
};
