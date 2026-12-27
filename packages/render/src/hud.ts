// The HUD (extension doc, Section 5.10; ADR-021, decisions 3 and 4) on the screen layer:
// the selected target's name, the inspect card, and a polite live region that
// announces what the card shows. Every string arrives already localized (rule 14)
// and is set with textContent: page text never enters our layers as HTML (rule 1).
import type { ScreenLayer } from "./screen-layer.js";

const CSS = `
.hud-target {
  position: absolute; left: 16px; bottom: 16px; max-width: min(360px, calc(100vw - 32px));
  padding: 4px 10px; border-radius: 6px; box-sizing: border-box;
  background: rgba(20, 26, 35, .9); color: #f3eee4; border: 1px solid #c4a774;
  font: 13px/1.4 system-ui, sans-serif; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.card {
  position: absolute; right: 16px; bottom: 16px; width: min(320px, calc(100vw - 32px));
  padding: 12px 14px; border-radius: 8px; box-sizing: border-box;
  background: #141a23; color: #f3eee4; border: 1px solid #c4a774;
  font: 14px/1.4 system-ui, sans-serif; box-shadow: 0 2px 12px rgba(0, 0, 0, .3);
}
.card .tag { font: bold 15px/1.3 ui-monospace, monospace; color: #c4a774; margin: 0 0 6px; }
.card .line { margin: 0 0 8px; }
.card dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 2px 10px; font-size: 12px; }
.card dt { font-family: ui-monospace, monospace; opacity: .8; }
.card dd { margin: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.notice {
  position: absolute; left: 50%; top: 16px; transform: translateX(-50%); max-width: min(420px, calc(100vw - 32px));
  padding: 6px 12px; border-radius: 6px; box-sizing: border-box;
  background: rgba(20, 26, 35, .95); color: #f3eee4; border: 1px solid #c4a774;
  font: 13px/1.4 system-ui, sans-serif; text-align: center;
}
.live { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
[hidden] { display: none !important; }
`;

export type InspectCard = { tag: string; line: string; properties: readonly (readonly [string, string])[] };

export type Hud = {
  /** Names the selected target; null hides the label. */
  select(name: string | null): void;
  /** Opens the inspect card, or closes it with null; an opened card is announced. */
  inspect(card: InspectCard | null): void;
  /** Shows a short message at the top for `ms`, and announces it; a newer one replaces it. */
  notice(text: string, ms: number): void;
  /** The message on screen now, or null. */
  noticeShown(): string | null;
  /** Says `text` in the live region only, with nothing on screen (the bag, M2 S2). */
  announce(text: string): void;
  /** What the live region announced last. */
  announced(): string;
  destroy(): void;
};

export const createHud = (screen: ScreenLayer): Hud => {
  const doc = screen.root.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string) => {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    return el;
  };
  const style = make("style");
  style.textContent = CSS;
  const label = make("div", "hud-target");
  label.setAttribute("aria-hidden", "true"); // the card's announcement carries it for screen readers
  label.hidden = true;
  const card = make("section", "card");
  card.hidden = true;
  const tag = make("p", "tag");
  const line = make("p", "line");
  const list = make("dl");
  card.append(tag, line, list);
  const note = make("div", "notice");
  note.setAttribute("aria-hidden", "true"); // the live region carries it for screen readers
  note.hidden = true;
  const win = doc.defaultView;
  let noteTimer: number | undefined;
  const live = make("div", "live");
  live.setAttribute("role", "status");
  live.setAttribute("aria-live", "polite");
  screen.root.append(style, label, card, note, live);
  let lastName: string | null = null;
  let lastAnnounced = "";

  return {
    select(name) {
      if (name === lastName) return;
      lastName = name;
      label.hidden = name === null;
      label.textContent = name ?? "";
    },
    inspect(next) {
      if (!next) {
        card.hidden = true;
        return;
      }
      tag.textContent = next.tag;
      line.textContent = next.line;
      list.replaceChildren(
        ...next.properties.flatMap(([k, v]) => {
          const dt = make("dt");
          dt.textContent = k;
          const dd = make("dd");
          dd.textContent = v;
          return [dt, dd];
        }),
      );
      card.hidden = false;
      lastAnnounced = `${next.tag}. ${next.line}`;
      live.textContent = lastAnnounced;
    },
    notice(text, ms) {
      if (noteTimer !== undefined) win?.clearTimeout(noteTimer);
      note.textContent = text;
      note.hidden = false;
      lastAnnounced = text;
      live.textContent = text;
      noteTimer = win?.setTimeout(() => {
        noteTimer = undefined;
        note.hidden = true;
      }, ms);
    },
    noticeShown: () => (note.hidden ? null : note.textContent),
    announce(text) {
      lastAnnounced = text;
      live.textContent = text;
    },
    announced: () => lastAnnounced,
    destroy: () => {
      if (noteTimer !== undefined) win?.clearTimeout(noteTimer);
      for (const el of [style, label, card, note, live]) el.remove();
    },
  };
};
