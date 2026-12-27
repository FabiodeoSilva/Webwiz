// The keys card (ADR-025, decision 1): every key and what it does, opened and
// closed with K while playing, without pausing. A small hint in the top right
// corner says which key opens it. Every string arrives already localized
// (rule 14) and is set with textContent.
import type { ScreenLayer } from "./screen-layer.js";

const CSS = `
.keys-hint {
  position: absolute; right: 16px; top: 16px;
  padding: 2px 8px; border-radius: 6px;
  background: rgba(20, 26, 35, .75); color: #f3eee4; border: 1px solid rgba(196, 167, 116, .6);
  font: 12px/1.4 system-ui, sans-serif; pointer-events: none; max-width: calc(100vw - 32px); box-sizing: border-box;
}
.keys-card {
  position: absolute; right: 16px; top: 44px; width: min(380px, calc(100vw - 32px));
  max-height: calc(100vh - 60px); overflow: auto;
  padding: 12px 14px; border-radius: 8px; box-sizing: border-box;
  background: rgba(20, 26, 35, .95); color: #f3eee4; border: 1px solid #c4a774;
  font: 13px/1.4 system-ui, sans-serif; box-shadow: 0 2px 12px rgba(0, 0, 0, .3);
  pointer-events: none;
}
.keys-card h2 { margin: 0 0 8px; font-size: 14px; color: #c4a774; }
.keys-card h3 { margin: 8px 0 4px; color: #c4a774; font-size: 11px; font-weight: 600; }
.keys-card dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 3px 12px; }
.keys-card dt { font-family: ui-monospace, monospace; color: #c4a774; white-space: nowrap; }
.keys-card dd { margin: 0; }
[hidden] { display: none !important; }
`;

export type KeysCardText = {
  /** The corner hint, e.g. "K: controls". */
  hint: string;
  title: string;
  /** [what it does, its keys], in the order shown. */
  rows: readonly (readonly [string, string])[];
  sections?: readonly { title: string; rows: readonly (readonly [string, string])[] }[];
};

export type KeysCard = {
  /** Opens the card, or closes it. */
  toggle(): void;
  shown(): boolean;
  /** Optional context; always retains the full-controls hint. */
  context(text: string | null): void;
  destroy(): void;
};

export const createKeysCard = (screen: ScreenLayer, text: KeysCardText): KeysCard => {
  const doc = screen.root.ownerDocument;
  const style = doc.createElement("style");
  style.textContent = CSS;
  const hint = doc.createElement("div");
  hint.className = "keys-hint";
  const textHint = text.hint;
  hint.textContent = textHint;
  const card = doc.createElement("section");
  card.className = "keys-card";
  card.hidden = true;
  const title = doc.createElement("h2");
  title.textContent = text.title;
  const addRows = (rows: KeysCardText["rows"]) => {
    const list = doc.createElement("dl");
    for (const [what, keys] of rows) {
      const dt = doc.createElement("dt");
      dt.textContent = keys;
      const dd = doc.createElement("dd");
      dd.textContent = what;
      list.append(dt, dd);
    }
    card.append(list);
  };
  card.append(title);
  if (text.sections?.length) {
    for (const group of text.sections) {
      const label = doc.createElement("h3");
      label.textContent = group.title;
      card.append(label);
      addRows(group.rows);
    }
  } else addRows(text.rows);
  screen.root.append(style, hint, card);
  return {
    toggle() {
      card.hidden = !card.hidden;
      hint.hidden = !card.hidden; // the card's own title says how to close it
    },
    shown: () => !card.hidden,
    context(text) {
      const next = text ? `${text} · ${textHint}` : textHint;
      if (hint.textContent !== next) hint.textContent = next;
    },
    destroy() {
      for (const el of [style, hint, card]) el.remove();
    },
  };
};
