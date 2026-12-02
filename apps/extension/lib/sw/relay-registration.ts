// The relay's registration (ADR-016): registered with scripting.registerContentScripts
// only while a game is active, and unregistered on every path that ends one.
// Registrations live in the browser, not the worker, so they survive worker
// restarts; persistAcrossSessions: false drops them on a browser restart.

export const RELAY_ID = "relay";

export const RELAY_SCRIPT = {
  id: RELAY_ID,
  js: ["relay.js"],
  matches: ["https://*.wikipedia.org/*"],
  runAt: "document_idle",
  allFrames: false,
  persistAcrossSessions: false,
} as const;

export type ScriptingRegistry = {
  registerContentScripts(scripts: (typeof RELAY_SCRIPT)[]): Promise<void>;
  unregisterContentScripts(filter: { ids: string[] }): Promise<void>;
  getRegisteredContentScripts(filter?: { ids: string[] }): Promise<{ id: string }[]>;
};

const isRegistered = async (scripting: ScriptingRegistry): Promise<boolean> =>
  (await scripting.getRegisteredContentScripts({ ids: [RELAY_ID] })).some((s) => s.id === RELAY_ID);

/** Registers the relay unless it already is (after a worker restart, or two summons racing). */
export const ensureRelay = async (scripting: ScriptingRegistry): Promise<void> => {
  if (await isRegistered(scripting)) return;
  try {
    await scripting.registerContentScripts([RELAY_SCRIPT]);
  } catch (error) {
    // A concurrent call may have registered it between the check and here; that's fine.
    if (!(await isRegistered(scripting))) throw error;
  }
};

/** Unregisters the relay if it is registered. */
export const removeRelay = async (scripting: ScriptingRegistry): Promise<void> => {
  if (!(await isRegistered(scripting))) return;
  try {
    await scripting.unregisterContentScripts({ ids: [RELAY_ID] });
  } catch (error) {
    if (await isRegistered(scripting)) throw error;
  }
};
