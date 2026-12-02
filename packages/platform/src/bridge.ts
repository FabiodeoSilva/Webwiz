// The game's side of extension messaging (extension doc, Sections 7.4 and 8).
// Every call first checks the extension context: after an extension update the
// running game is orphaned and chrome.runtime.id disappears, so the game tears
// down instead of calling into a dead runtime.

export type RuntimeLike = {
  readonly id?: string;
  sendMessage(message: unknown): Promise<unknown>;
  onMessage: {
    addListener(cb: (message: unknown) => void): void;
    removeListener(cb: (message: unknown) => void): void;
  };
};

export class ExtensionContextGone extends Error {
  constructor() {
    super("The extension was updated or removed; this game is orphaned");
    this.name = "ExtensionContextGone";
  }
}

export type Bridge = {
  /** Whether the extension context is still alive. */
  alive(): boolean;
  /** Sends a request to the service worker; throws ExtensionContextGone if it can't. */
  send(message: unknown): Promise<unknown>;
  /** Listens for pushes from the service worker; returns the cleanup. */
  listen(handler: (message: unknown) => void): () => void;
};

export const createBridge = (getRuntime: () => RuntimeLike | undefined): Bridge => {
  const alive = () => {
    try {
      return Boolean(getRuntime()?.id);
    } catch {
      return false; // some browsers throw on access once the context is invalidated
    }
  };
  return {
    alive,
    send: async (message) => {
      const runtime = getRuntime();
      if (!runtime || !alive()) throw new ExtensionContextGone();
      return runtime.sendMessage(message);
    },
    listen: (handler) => {
      const runtime = getRuntime();
      if (!runtime || !alive()) return () => undefined;
      runtime.onMessage.addListener(handler);
      return () => {
        if (alive()) runtime.onMessage.removeListener(handler);
      };
    },
  };
};
