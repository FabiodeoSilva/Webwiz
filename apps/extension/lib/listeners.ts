// Every service-worker listener is registered here, synchronously, at start-up
// (extension doc, Section 6.1). The zero-idle-cost gate checks this list: an
// event with a listener wakes the worker, so only events a player causes (or
// install and browser start) may have one. Nothing that fires while someone is
// just reading Wikipedia.
import { isWikipediaUrl } from "./coordinator";

type Tab = { id?: number; url?: string };

/** The slice of the extension API the listeners need. Typed loosely so tests can pass a recorder. */
export type ListenerApi = {
  action: { onClicked: { addListener(cb: (tab: Tab) => void): void } };
  commands: { onCommand: { addListener(cb: (command: string, tab?: Tab) => void): void } };
  runtime: { onInstalled: { addListener(cb: () => void): void } };
};

export const registerListeners = (api: ListenerApi, toggleGame: (tabId: number) => unknown): void => {
  // A tab's URL is only visible on hosts we have access to, so this also skips every other site.
  const toggle = (tab: Tab | undefined) => {
    if (tab?.id !== undefined && isWikipediaUrl(tab.url)) void toggleGame(tab.id);
  };
  api.action.onClicked.addListener(toggle);
  api.commands.onCommand.addListener((command, tab) => {
    if (command === "toggle-game") toggle(tab);
  });
  api.runtime.onInstalled.addListener(() => {
    // Defaults, migrations and the first-run consent screen arrive with the Store (M1/M2).
  });
};
