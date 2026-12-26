// Every service-worker listener is registered here, synchronously, at start-up
// (extension doc, Section 6.1). The zero-idle-cost gate checks this list: an
// event with a listener wakes the worker, so only events a player causes (or
// install and browser start), and messages from our own scripts, may have one.
// Never a browsing event such as tabs.onUpdated (ADR-016).
import { TOGGLE_COMMAND, isWikipediaUrl, type Sender } from "./coordinator";

type Tab = { id?: number; url?: string };

/** The slice of the extension API the listeners need. Typed loosely so tests can pass a recorder. */
export type ListenerApi = {
  action: { onClicked: { addListener(cb: (tab: Tab) => void): void } };
  commands: { onCommand: { addListener(cb: (command: string, tab?: Tab) => void): void } };
  runtime: {
    onInstalled: { addListener(cb: () => void): void };
    onStartup: { addListener(cb: () => void): void };
    onMessage: { addListener(cb: (message: unknown, sender: Sender, sendResponse: (response: unknown) => void) => boolean): void };
  };
};

export type ListenerHandlers = {
  toggleGame(tabId: number): unknown;
  installed(): Promise<void>;
  /** Browser start: recovery of an item left in hand (H1). */
  startup(): Promise<void>;
  message(message: unknown, sender: Sender): Promise<unknown>;
  /** Playtest builds: the toolbar button on a tab that isn't Wikipedia opens the lab (owner, 2026-12-26). */
  openLab?(): void;
};

export const registerListeners = (api: ListenerApi, handlers: ListenerHandlers): void => {
  // A tab's URL is only visible on hosts we have access to, so this also skips every other site.
  const toggle = (tab: Tab | undefined) => {
    if (tab?.id !== undefined && isWikipediaUrl(tab.url)) void handlers.toggleGame(tab.id);
  };
  // The button only: the keyboard shortcut stays the game's.
  api.action.onClicked.addListener((tab) => {
    if (isWikipediaUrl(tab.url)) toggle(tab);
    else handlers.openLab?.();
  });
  api.commands.onCommand.addListener((command, tab) => {
    if (command === TOGGLE_COMMAND) toggle(tab);
  });
  api.runtime.onInstalled.addListener(() => {
    // Defaults, migrations and the first-run consent screen arrive with the Store (M1/M2).
    void handlers.installed();
  });
  api.runtime.onStartup.addListener(() => {
    void handlers.startup();
  });
  api.runtime.onMessage.addListener((message, sender, sendResponse) => {
    void handlers.message(message, sender).then(sendResponse);
    return true; // the reply is asynchronous
  });
};
