import { Window } from "happy-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPauseMenu, createScreenLayer, type PauseMenuStrings } from "../src/index.js";

const STRINGS: PauseMenuStrings = {
  title: "Paused",
  resume: "Resume",
  echo: "Race your echo",
  recenter: "Bring the camera back",
  controls: "Controls",
  privacy: "Privacy",
  dismiss: "Dismiss the wizard",
  back: "Back",
  privacyIntro: "Share anonymous stats to help the wizard.",
  statsSwitch: "Share play stats",
  crashSwitch: "Send crash reports",
  consentTitle: "Before you play",
  consentIntro: "Both stay off unless you turn them on.",
  consentContinue: "Play",
  consentUnsaved: "Not saved yet.",
  consentRetry: "Try again",
  claimTitle: "Where's my wizard?",
  claimIntro: "Your wizard is in another tab. Bring him here?",
  claimYes: "Bring him here",
  claimNo: "Leave him",
  build: "0.4.0 · p1 · 29f1a9c",
  bindings: [
    ["Move left", "← / A"],
    ["Pause", "Esc"],
  ],
};

let doc: Document;
let page: HTMLButtonElement;
beforeEach(() => {
  doc = new Window({ url: "https://en.wikipedia.org/wiki/X" }).document as unknown as Document;
  page = doc.createElement("button");
  doc.body.append(page);
});

const setup = () => {
  const screen = createScreenLayer(doc, "ww-s1");
  const actions = { resume: vi.fn(), echo: vi.fn(), recenter: vi.fn(), dismiss: vi.fn(), controlsOpened: vi.fn(), consentChanged: vi.fn(), consentAnswered: vi.fn(), consentRetry: vi.fn(), claimAnswered: vi.fn() };
  const menu = createPauseMenu(screen, STRINGS, actions);
  const panel = screen.root.querySelector(".pause") as HTMLElement;
  const buttons = () => [...panel.querySelectorAll("button")].filter((b) => !b.closest("[hidden]"));
  const focused = () => (doc.activeElement === screen.host ? (screen.root as unknown as { activeElement: Element | null }).activeElement : doc.activeElement);
  const switches = () => [...panel.querySelectorAll<HTMLInputElement>("input[role=switch]")].filter((b) => !b.closest("[hidden]"));
  return { screen, actions, menu, panel, buttons, switches, focused };
};

describe("pause menu (M1 PR F; ADR-021, decision 6)", () => {
  it("is hidden until opened, then a labelled modal dialog that takes clicks", () => {
    const { menu, panel } = setup();
    expect(panel.hidden).toBe(true);
    expect(menu.view()).toBeNull();
    menu.open();
    expect(panel.hidden).toBe(false);
    expect(menu.view()).toBe("main");
    expect(panel.getAttribute("role")).toBe("dialog");
    expect(panel.getAttribute("aria-modal")).toBe("true");
    expect(panel.querySelector(`#${panel.getAttribute("aria-labelledby")}`)?.textContent).toBe("Paused");
  });

  it("shows the build's stamp at the foot, in every view (owner, 12-30)", () => {
    const { menu, panel } = setup();
    const stamp = () => [...panel.querySelectorAll("p")].filter((p) => !p.closest("[hidden]")).map((p) => p.textContent);
    menu.open();
    expect(stamp()).toContain("0.4.0 · p1 · 29f1a9c");
    menu.openConsent();
    expect(stamp()).toContain("0.4.0 · p1 · 29f1a9c");
  });

  it("offers Resume, Controls, Privacy, Race your echo, Bring the camera back and Dismiss, and moves focus to Resume", () => {
    const { menu, buttons, focused } = setup();
    menu.open();
    expect(buttons().map((b) => b.textContent)).toEqual(["Resume", "Controls", "Privacy", "Race your echo", "Bring the camera back", "Dismiss the wizard"]);
    expect(focused()).toBe(buttons()[0]);
  });

  it("calls resume, echo, recenter and dismiss from their buttons", () => {
    const { menu, buttons, actions } = setup();
    menu.open();
    buttons()[0]!.click();
    expect(actions.resume).toHaveBeenCalledOnce();
    buttons()[3]!.click();
    expect(actions.echo).toHaveBeenCalledOnce();
    buttons()[4]!.click();
    expect(actions.recenter).toHaveBeenCalledOnce();
    buttons()[5]!.click();
    expect(actions.dismiss).toHaveBeenCalledOnce();
  });

  it("shows the controls and the shortcut, and Back returns to the button that opened them", () => {
    const { menu, buttons, actions, panel, focused } = setup();
    menu.open();
    buttons()[1]!.click();
    expect(menu.view()).toBe("controls");
    expect(actions.controlsOpened).toHaveBeenCalledOnce();
    expect([...panel.querySelectorAll(".controls dt")].map((d) => d.textContent)).toEqual(["Move left", "Pause"]);
    expect([...panel.querySelectorAll(".controls dd")].map((d) => d.textContent)).toEqual(["← / A", "Esc"]);
    menu.setShortcut("Summon or dismiss: Ctrl+Shift+X");
    expect(panel.querySelector(".shortcut")?.textContent).toBe("Summon or dismiss: Ctrl+Shift+X");
    expect(buttons().map((b) => b.textContent)).toEqual(["Back"]);
    expect(focused()).toBe(buttons()[0]);
    buttons()[0]!.click();
    expect(menu.view()).toBe("main");
    expect(focused()?.textContent).toBe("Controls");
  });

  it("shows an opt-out the worker hasn't saved as off, 'not saved yet', with a retry (R5)", () => {
    const { menu, buttons, switches, panel, actions, focused } = setup();
    menu.open();
    buttons()[2]!.click();
    expect(menu.view()).toBe("privacy");
    expect(buttons().map((b) => b.textContent)).toEqual(["Back"]); // control: nothing to retry
    expect(focused()?.textContent).toBe("Back"); // never the hidden retry
    menu.setConsent({ telemetry: false, crashReports: true }, true);
    expect(switches()[0]!.checked).toBe(false);
    expect(panel.querySelector(".unsaved:not([hidden]) p")?.textContent).toBe("Not saved yet.");
    expect(buttons().map((b) => b.textContent)).toEqual(["Try again", "Back"]);
    buttons()[0]!.click();
    expect(actions.consentRetry).toHaveBeenCalledTimes(1);
    menu.setConsent({ telemetry: false, crashReports: true }, false);
    expect(panel.querySelector(".unsaved:not([hidden])")).toBeNull();
    expect(buttons().map((b) => b.textContent)).toEqual(["Back"]);
  });

  it("shows the two consent switches in Privacy, as they stand, and reports a change (M1 PR I)", () => {
    const { menu, buttons, switches, panel, actions } = setup();
    menu.setConsent({ telemetry: false, crashReports: true });
    menu.open();
    buttons()[2]!.click();
    expect(menu.view()).toBe("privacy");
    expect(panel.querySelector(".privacy p")?.textContent).toBe("Share anonymous stats to help the wizard.");
    const [stats, crashes] = switches();
    expect([stats!.checked, crashes!.checked]).toEqual([false, true]);
    expect(stats!.closest("label")?.textContent).toBe("Share play stats");
    stats!.click();
    expect(actions.consentChanged).toHaveBeenCalledWith({ telemetry: true }); // its own field only (R3)
    crashes!.click();
    expect(actions.consentChanged).toHaveBeenLastCalledWith({ crashReports: false });
    expect(actions.consentAnswered).not.toHaveBeenCalled();
  });

  it("opens the consent card with both switches off; Play and Esc both answer it (M1 PR I)", () => {
    const { menu, buttons, switches, panel, actions } = setup();
    menu.openConsent();
    expect(menu.view()).toBe("consent");
    expect(panel.querySelector("h2")?.textContent).toBe("Before you play");
    expect(switches().map((s) => s.checked)).toEqual([false, false]);
    switches()[1]!.click();
    expect(actions.consentChanged).not.toHaveBeenCalled(); // the card answers once, when it closes
    buttons().at(-1)!.click(); // Play resumes, like Resume; the game then closes the menu
    expect(actions.resume).toHaveBeenCalledTimes(1);
    menu.close();
    expect(actions.consentAnswered).toHaveBeenCalledWith(false, true);
    expect(menu.view()).toBe(null);
    menu.openConsent();
    menu.close(); // Esc: the switches as they stand
    expect(actions.consentAnswered).toHaveBeenLastCalledWith(false, true);
    menu.open();
    expect(panel.querySelector("h2")?.textContent).toBe("Paused");
  });

  it("opens the claim card (M2 N3): Yes and No answer it; closing it answers nothing", () => {
    const { menu, buttons, panel, actions, focused } = setup();
    menu.openClaim();
    expect(menu.view()).toBe("claim");
    expect(panel.querySelector("h2")?.textContent).toBe("Where's my wizard?");
    expect(panel.querySelector(".claim p")?.textContent).toBe("Your wizard is in another tab. Bring him here?");
    expect(buttons().map((b) => b.textContent)).toEqual(["Bring him here", "Leave him"]);
    expect(focused()).toBe(buttons()[0]);
    buttons()[1]!.click();
    expect(actions.claimAnswered).toHaveBeenLastCalledWith(false);
    buttons()[0]!.click();
    expect(actions.claimAnswered).toHaveBeenLastCalledWith(true);
    menu.close();
    expect(actions.claimAnswered).toHaveBeenCalledTimes(2);
    expect(actions.resume).not.toHaveBeenCalled();
    expect(menu.view()).toBe(null);
  });

  it("keeps Tab inside the menu, both ways", () => {
    const { menu, buttons, panel, focused } = setup();
    menu.open();
    const tab = (shiftKey = false) => {
      const e = new (doc.defaultView as unknown as typeof globalThis).KeyboardEvent("keydown", { key: "Tab", shiftKey, bubbles: true, cancelable: true });
      (focused() as HTMLElement).dispatchEvent(e);
      return e;
    };
    expect(tab(true).defaultPrevented).toBe(true);
    expect(focused()).toBe(buttons()[5]);
    expect(tab().defaultPrevented).toBe(true);
    expect(focused()).toBe(buttons()[0]);
    void panel;
  });

  it("gives focus back to what had it, and leaves nothing behind on destroy", () => {
    const { menu, screen } = setup();
    page.focus();
    menu.open();
    expect(doc.activeElement).toBe(screen.host);
    menu.close();
    expect(menu.view()).toBeNull();
    expect(doc.activeElement).toBe(page);
    menu.destroy();
    expect(screen.root.querySelector(".pause")).toBeNull();
  });
});
