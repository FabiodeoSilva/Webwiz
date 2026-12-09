// The pause menu (M1 PR F; ADR-021, decision 6; extension doc, Section 2.3) on
// the screen layer: Resume, Controls, Privacy, Dismiss. Esc opens it and moves
// focus into it, because the player asked; Tab stays inside it while it's open,
// and closing it gives focus back to what had it. It takes clicks (the rest of
// the screen layer doesn't) but covers nothing else: while paused the page is
// the player's. Every string arrives already localized (rule 14) and is set with
// textContent.
import type { ScreenLayer } from "./screen-layer.js";

const CSS = `
.pause {
  position: absolute; left: 50%; top: 50%; transform: translate(-50%, -50%);
  width: min(340px, calc(100vw - 32px)); max-height: calc(100vh - 32px); overflow: auto;
  padding: 16px; border-radius: 10px; box-sizing: border-box; pointer-events: auto;
  background: #2b2460; color: #fff; border: 1px solid #f5d76e;
  font: 14px/1.4 system-ui, sans-serif; box-shadow: 0 4px 24px rgba(0, 0, 0, .4);
}
.pause h2 { margin: 0 0 12px; font: bold 18px/1.3 system-ui, sans-serif; color: #f5d76e; }
.pause button {
  display: block; width: 100%; margin: 0 0 8px; padding: 8px 12px; border-radius: 6px; box-sizing: border-box;
  background: #3a3180; color: #fff; border: 1px solid #6c60c8; font: 14px/1.3 system-ui, sans-serif; text-align: left; cursor: pointer;
}
.pause button:hover { background: #463c99; }
.pause button:focus-visible { outline: 2px solid #f5d76e; outline-offset: 2px; }
.pause dl { margin: 0 0 12px; display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; }
.pause dd { margin: 0; font-family: ui-monospace, monospace; text-align: right; }
.pause p { margin: 0 0 12px; }
[hidden] { display: none !important; }
`;

export type PauseMenuStrings = {
  title: string;
  resume: string;
  controls: string;
  privacy: string;
  dismiss: string;
  back: string;
  /** The Privacy view's text until the consent switches land (PR I). */
  privacyLine: string;
  /** What each action does and its keys, in order. */
  bindings: readonly (readonly [action: string, keys: string])[];
};

export type PauseMenuActions = {
  resume(): void;
  dismiss(): void;
  /** Controls opened: the caller asks for the shortcut, then calls setShortcut. */
  controlsOpened(): void;
};

export type PauseView = "main" | "controls" | "privacy";

export type PauseMenu = {
  open(): void;
  close(): void;
  /** The view on screen, or null when closed. */
  view(): PauseView | null;
  /** The line under the controls about the summon shortcut. */
  setShortcut(text: string): void;
  destroy(): void;
};

export const createPauseMenu = (screen: ScreenLayer, strings: PauseMenuStrings, actions: PauseMenuActions): PauseMenu => {
  const doc = screen.root.ownerDocument;
  const make = <K extends keyof HTMLElementTagNameMap>(tag: K, cls?: string, text?: string) => {
    const el = doc.createElement(tag);
    if (cls) el.className = cls;
    if (text !== undefined) el.textContent = text;
    return el;
  };
  const button = (text: string, onClick: () => void) => {
    const b = make("button", undefined, text);
    b.type = "button";
    b.addEventListener("click", onClick);
    return b;
  };

  const style = make("style");
  style.textContent = CSS;
  const panel = make("section", "pause");
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-modal", "true");
  const titleId = `${screen.host.id}-pause-title`;
  panel.setAttribute("aria-labelledby", titleId);
  panel.hidden = true;
  const title = make("h2", undefined, strings.title);
  title.id = titleId;

  const views = {} as Record<PauseView, HTMLElement>;
  let current: PauseView | null = null;
  let opener: HTMLButtonElement | null = null;
  let before: Element | null = null;

  const show = (next: PauseView, focus?: HTMLElement | null) => {
    current = next;
    for (const [name, el] of Object.entries(views)) el.hidden = name !== next;
    (focus ?? views[next].querySelector("button"))?.focus();
  };
  const back = () => show("main", opener);

  const controlsButton = button(strings.controls, () => {
    opener = controlsButton;
    show("controls");
    actions.controlsOpened();
  });
  const privacyButton = button(strings.privacy, () => {
    opener = privacyButton;
    show("privacy");
  });
  views.main = make("div", "main");
  views.main.append(button(strings.resume, () => actions.resume()), controlsButton, privacyButton, button(strings.dismiss, () => actions.dismiss()));

  views.controls = make("div", "controls");
  const list = make("dl");
  list.append(...strings.bindings.flatMap(([action, keys]) => [make("dt", undefined, action), make("dd", undefined, keys)]));
  const shortcut = make("p", "shortcut");
  views.controls.append(list, shortcut, button(strings.back, back));

  views.privacy = make("div", "privacy");
  views.privacy.append(make("p", undefined, strings.privacyLine), button(strings.back, back));

  panel.append(title, views.main, views.controls, views.privacy);
  screen.root.append(style, panel);

  // Tab stays in the menu: from the last button to the first, and back.
  panel.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || current === null) return;
    const buttons = [...views[current].querySelectorAll("button")];
    const active = (screen.root as unknown as { activeElement: Element | null }).activeElement;
    const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
    if (active !== edge && buttons.includes(active as HTMLButtonElement)) return;
    e.preventDefault();
    (e.shiftKey ? buttons.at(-1) : buttons[0])?.focus();
  });

  return {
    open() {
      if (current !== null) return;
      before = doc.activeElement;
      panel.hidden = false;
      opener = null;
      show("main");
    },
    close() {
      if (current === null) return;
      current = null;
      panel.hidden = true;
      const back = before as HTMLElement | null;
      before = null;
      if (back && back !== screen.host && back !== doc.body && back.isConnected) back.focus();
      else if (doc.activeElement === screen.host) screen.host.blur();
    },
    view: () => current,
    setShortcut(text) {
      shortcut.textContent = text;
    },
    destroy() {
      style.remove();
      panel.remove();
    },
  };
};
