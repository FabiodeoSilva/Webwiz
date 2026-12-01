// Every service-worker listener is registered here, synchronously, at start-up
// (extension doc, Section 6.1). The zero-idle-cost gate checks this list: an
// event with a listener wakes the worker, so only events a player causes (or
// install and browser start) may have one. Nothing that fires while someone is
// just reading Wikipedia.

/** The slice of the extension API the listeners need. Typed loosely so tests can pass a recorder. */
export type ListenerApi = {
  action: { onClicked: { addListener(cb: (tab: { id?: number }) => void): void } };
  commands: { onCommand: { addListener(cb: (command: string, tab?: { id?: number }) => void): void } };
  runtime: { onInstalled: { addListener(cb: () => void): void } };
};

/** Summon or dismiss in a tab. Skeleton slice 1 fills this in: inject game.js, idempotently. */
export const toggleGame = async (_tabId: number): Promise<void> => {};

export const registerListeners = (api: ListenerApi): void => {
  api.action.onClicked.addListener((tab) => {
    if (tab.id !== undefined) void toggleGame(tab.id);
  });
  api.commands.onCommand.addListener((command, tab) => {
    if (command === "toggle-game" && tab?.id !== undefined) void toggleGame(tab.id);
  });
  api.runtime.onInstalled.addListener(() => {
    // Defaults, migrations and the first-run consent screen arrive with the Store (M1/M2).
  });
};
