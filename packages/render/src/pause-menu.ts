// The pause menu (M1 PR F; ADR-021, decision 6; extension doc, Section 2.3) on
// the screen layer: Resume, Controls, Privacy, Dismiss. Privacy holds the two
// consent switches; the same panel shows the consent card on the first summon
// (M1 PR I), answered once when it closes, by its button or by Esc. Esc opens it and moves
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
  background: #141a23; color: #f3eee4; border: 1px solid #c4a774;
  font: 14px/1.4 system-ui, sans-serif; box-shadow: 0 4px 24px rgba(0, 0, 0, .4);
}
.pause h2 { margin: 0 0 12px; font: bold 18px/1.3 system-ui, sans-serif; color: #c4a774; }
.pause button {
  display: block; width: 100%; margin: 0 0 8px; padding: 8px 12px; border-radius: 6px; box-sizing: border-box;
  background: #222c3a; color: #f3eee4; border: 1px solid #4a5d72; font: 14px/1.3 system-ui, sans-serif; text-align: left; cursor: pointer;
}
.pause button:hover { background: #2d3a4b; }
.pause button:focus-visible { outline: 2px solid #c4a774; outline-offset: 2px; }
.pause dl { margin: 0 0 12px; display: grid; grid-template-columns: 1fr auto; gap: 4px 12px; }
.pause .unsaved { display: flex; align-items: center; gap: 8px; margin: 8px 0; }
.pause .unsaved[hidden] { display: none; }
.pause .unsaved p { margin: 0; color: #f0b44c; }
.pause .build { margin: 12px 0 0; font: 11px/1.2 ui-monospace, monospace; color: #9aa7b4; text-align: center; }
.pause dd { margin: 0; font-family: ui-monospace, monospace; text-align: right; }
.pause p { margin: 0 0 12px; }
.pause label { display: flex; align-items: center; gap: 8px; margin: 0 0 10px; cursor: pointer; }
.pause input[role=switch] { width: 18px; height: 18px; margin: 0; accent-color: #c4a774; cursor: pointer; }
.pause input[role=switch]:focus-visible { outline: 2px solid #c4a774; outline-offset: 2px; }
[hidden] { display: none !important; }
`;

export type PauseMenuStrings = {
  title: string;
  resume: string;
  /** Race the echo of your last run on this page (S12). */
  echo: string;
  /** Bring the camera back to the wizard (ADR-025: also on H). */
  recenter: string;
  controls: string;
  privacy: string;
  dismiss: string;
  back: string;
  /** Above the switches in Privacy. */
  privacyIntro: string;
  statsSwitch: string;
  crashSwitch: string;
  /** The consent card on the first summon (M1 PR I). */
  consentTitle: string;
  consentIntro: string;
  consentContinue: string;
  /** Under Privacy's switches while an opt-out isn't saved yet (R5), and its retry button. */
  consentUnsaved: string;
  consentRetry: string;
  /** The claim card (M2 N3): the game runs in another tab. */
  claimTitle: string;
  claimIntro: string;
  claimYes: string;
  claimNo: string;
  /** The build's stamp, at the foot of every view: version, preset and commit. */
  build: string;
  /** What each action does and its keys, in order. */
  bindings: readonly (readonly [action: string, keys: string])[];
  /** Preview builds (ADR-032 spike): the switch for out-of-control Jay as a body; absent, no switch. */
  jayBodySwitch?: string;
};

export type PauseMenuActions = {
  resume(): void;
  /** Race your echo: the game replays your last run here and plays on (S12). */
  echo(): void;
  /** Bring the camera back to the wizard and play on (ADR-025). */
  recenter(): void;
  dismiss(): void;
  /** Controls opened: the caller asks for the shortcut, then calls setShortcut. */
  controlsOpened(): void;
  /** A switch changed in Privacy: that switch only (R3), so a stale view can't overwrite the other. */
  consentChanged(change: Partial<ConsentSwitches>): void;
  /** The consent card closed, by its button or Esc: the switches as they stand. */
  consentAnswered(telemetry: boolean, crashReports: boolean): void;
  /** "Try again" on an opt-out that isn't saved yet (R5). */
  consentRetry(): void;
  /** Yes or No on the claim card; the caller closes the menu (Esc on the card is the caller's No). */
  claimAnswered(bring: boolean): void;
  /** The out-of-control switch changed (preview builds). */
  jayBodyChanged?(on: boolean): void;
};

export type PauseView = "main" | "controls" | "privacy" | "consent" | "claim";
export type ConsentSwitches = { telemetry: boolean; crashReports: boolean };

export type PauseMenu = {
  open(): void;
  close(): void;
  /** The view on screen, or null when closed. */
  view(): PauseView | null;
  /** The line under the controls about the summon shortcut. */
  setShortcut(text: string): void;
  /** The consent switches as the worker has them; `unsaved`: an opt-out not saved yet, with a retry (R5). */
  setConsent(state: ConsentSwitches, unsaved?: boolean): void;
  /** What Privacy's switches show now. */
  consentShown(): ConsentSwitches;
  /** Opens the consent card, both switches off unless already on. */
  openConsent(): void;
  /** Opens the claim card (M2 N3): "Bring him here?" */
  openClaim(): void;
  /** The out-of-control switch as the game has it (preview builds). */
  setJayBody(on: boolean): void;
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
    (focus ?? [...views[next].querySelectorAll("button")].find((b) => !b.closest("[hidden]")))?.focus();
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
  /** A pair of switches: Privacy's report each change, its own field only; the card's report once, on close. */
  const switchPair = (onChange: ((change: Partial<ConsentSwitches>) => void) | null) => {
    const one = (text: string, field: keyof ConsentSwitches) => {
      const input = make("input");
      input.type = "checkbox";
      input.setAttribute("role", "switch");
      if (onChange) input.addEventListener("change", () => onChange({ [field]: input.checked }));
      const label = make("label");
      label.append(input, doc.createTextNode(text));
      return { input, label };
    };
    return { stats: one(strings.statsSwitch, "telemetry"), crashes: one(strings.crashSwitch, "crashReports") };
  };
  const privacySwitches = switchPair((change) => actions.consentChanged(change));
  const cardSwitches = switchPair(null);
  views.main = make("div", "main");
  views.main.append(button(strings.resume, () => actions.resume()), controlsButton, privacyButton, button(strings.echo, () => actions.echo()), button(strings.recenter, () => actions.recenter()), button(strings.dismiss, () => actions.dismiss()));
  // Preview builds: out-of-control Jay as a body (ADR-032 spike), a switch at the foot of the main view.
  const jayBody = make("input");
  jayBody.type = "checkbox";
  jayBody.setAttribute("role", "switch");
  if (strings.jayBodySwitch !== undefined) {
    jayBody.addEventListener("change", () => actions.jayBodyChanged?.(jayBody.checked));
    const label = make("label");
    label.append(jayBody, doc.createTextNode(strings.jayBodySwitch));
    views.main.append(label);
  }

  views.controls = make("div", "controls");
  const list = make("dl");
  list.append(...strings.bindings.flatMap(([action, keys]) => [make("dt", undefined, action), make("dd", undefined, keys)]));
  const shortcut = make("p", "shortcut");
  views.controls.append(list, shortcut, button(strings.back, back));

  views.privacy = make("div", "privacy");
  const unsaved = make("div", "unsaved");
  unsaved.hidden = true;
  unsaved.append(make("p", undefined, strings.consentUnsaved), button(strings.consentRetry, () => actions.consentRetry()));
  views.privacy.append(make("p", undefined, strings.privacyIntro), privacySwitches.stats.label, privacySwitches.crashes.label, unsaved, button(strings.back, back));

  views.consent = make("div", "consent");
  // Its button resumes, like Resume: the caller closes the menu, which answers the card.
  views.consent.append(make("p", undefined, strings.consentIntro), cardSwitches.stats.label, cardSwitches.crashes.label, button(strings.consentContinue, () => actions.resume()));

  views.claim = make("div", "claim");
  views.claim.append(make("p", undefined, strings.claimIntro), button(strings.claimYes, () => actions.claimAnswered(true)), button(strings.claimNo, () => actions.claimAnswered(false)));

  panel.append(title, views.main, views.controls, views.privacy, views.consent, views.claim, make("p", "build", strings.build));
  screen.root.append(style, panel);

  // Tab stays in the menu: from the last button to the first, and back.
  panel.addEventListener("keydown", (e) => {
    if (e.key !== "Tab" || current === null) return;
    const buttons = [...views[current].querySelectorAll<HTMLElement>("button, input")].filter((b) => !b.closest("[hidden]"));
    const active = (screen.root as unknown as { activeElement: Element | null }).activeElement;
    const edge = e.shiftKey ? buttons[0] : buttons.at(-1);
    if (active !== edge && buttons.includes(active as HTMLElement)) return;
    e.preventDefault();
    (e.shiftKey ? buttons.at(-1) : buttons[0])?.focus();
  });

  const openAt = (view: PauseView) => {
    if (current !== null) return;
    before = doc.activeElement;
    panel.hidden = false;
    opener = null;
    title.textContent = view === "consent" ? strings.consentTitle : view === "claim" ? strings.claimTitle : strings.title;
    show(view);
  };

  const menu: PauseMenu = {
    open() {
      openAt("main");
    },
    openConsent() {
      cardSwitches.stats.input.checked = privacySwitches.stats.input.checked;
      cardSwitches.crashes.input.checked = privacySwitches.crashes.input.checked;
      openAt("consent");
    },
    openClaim() {
      openAt("claim");
    },
    setJayBody(on) {
      jayBody.checked = on;
    },
    close() {
      if (current === null) return;
      if (current === "consent") {
        const answer = { telemetry: cardSwitches.stats.input.checked, crashReports: cardSwitches.crashes.input.checked };
        menu.setConsent(answer);
        actions.consentAnswered(answer.telemetry, answer.crashReports);
      }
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
    setConsent(state, notSaved = false) {
      privacySwitches.stats.input.checked = state.telemetry;
      privacySwitches.crashes.input.checked = state.crashReports;
      unsaved.hidden = !notSaved;
    },
    consentShown: () => ({ telemetry: privacySwitches.stats.input.checked, crashReports: privacySwitches.crashes.input.checked }),
    destroy() {
      style.remove();
      panel.remove();
    },
  };
  return menu;
};
