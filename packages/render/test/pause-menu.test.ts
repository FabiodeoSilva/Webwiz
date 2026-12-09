import { Window } from "happy-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createPauseMenu, createScreenLayer, type PauseMenuStrings } from "../src/index.js";

const STRINGS: PauseMenuStrings = {
  title: "Paused",
  resume: "Resume",
  controls: "Controls",
  privacy: "Privacy",
  dismiss: "Dismiss the wizard",
  back: "Back",
  privacyLine: "Nothing leaves your browser.",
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
  const actions = { resume: vi.fn(), dismiss: vi.fn(), controlsOpened: vi.fn() };
  const menu = createPauseMenu(screen, STRINGS, actions);
  const panel = screen.root.querySelector(".pause") as HTMLElement;
  const buttons = () => [...panel.querySelectorAll("button")].filter((b) => !b.closest("[hidden]"));
  const focused = () => (doc.activeElement === screen.host ? (screen.root as unknown as { activeElement: Element | null }).activeElement : doc.activeElement);
  return { screen, actions, menu, panel, buttons, focused };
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

  it("offers Resume, Controls, Privacy and Dismiss, and moves focus to Resume", () => {
    const { menu, buttons, focused } = setup();
    menu.open();
    expect(buttons().map((b) => b.textContent)).toEqual(["Resume", "Controls", "Privacy", "Dismiss the wizard"]);
    expect(focused()).toBe(buttons()[0]);
  });

  it("calls resume and dismiss from their buttons", () => {
    const { menu, buttons, actions } = setup();
    menu.open();
    buttons()[0]!.click();
    expect(actions.resume).toHaveBeenCalledOnce();
    buttons()[3]!.click();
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

  it("shows the privacy stub", () => {
    const { menu, buttons, panel } = setup();
    menu.open();
    buttons()[2]!.click();
    expect(menu.view()).toBe("privacy");
    expect(panel.querySelector(".privacy p")?.textContent).toBe("Nothing leaves your browser.");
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
    expect(focused()).toBe(buttons()[3]);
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
