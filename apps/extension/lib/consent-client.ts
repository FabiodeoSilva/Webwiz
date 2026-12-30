// The game's view of consent (R3; external review 2026-12-30, finding 4). The worker
// owns consent (rule 6); the pause menu's Privacy switches only ever show what it
// confirmed, and stats follow it on the safe side.
// - `adopt`: the worker's consent, from game.ready or game.resume.
// - `change`: the switches the player changed, only those (the consent card answers
//   both; a Privacy switch, its own). The worker merges them and replies with what it
//   saved, which the menu then shows. A reply older than the latest change shows
//   nothing: the latest one will.
// - A write the game couldn't confirm re-reads consent (consent.get) and shows that;
//   if the read fails too, the menu goes back to the last consent the worker confirmed.
// - Turning stats off stops them at once; turning them on waits for the worker.
// - The lab never shares: whatever the player clicks, it asks for the switch off.
import { isConsentState, isRes, type ConsentChange, type ConsentState } from "@webwiz/protocol";

export type ConsentSwitches = { telemetry: boolean; crashReports: boolean };

export type ConsentClientDeps = {
  /** Sends a request to the worker; resolves to its reply, or null with no answer. */
  ask(request: unknown): Promise<unknown>;
  /** Shows the switches in the menu. */
  show(state: ConsentSwitches): void;
  lab: boolean;
};

export const createConsentClient = (deps: ConsentClientDeps) => {
  let confirmed: ConsentSwitches = { telemetry: false, crashReports: false };
  /** Stats turned off and not yet confirmed: they stop now. */
  let statsOff = false;
  let latest = 0;
  let gone = false;

  const adopt = (state: ConsentState | ConsentSwitches) => {
    if (gone) return;
    confirmed = { telemetry: state.telemetry, crashReports: state.crashReports };
    statsOff = false;
    deps.show(confirmed);
  };

  const reply = (raw: unknown): ConsentState | null => (isRes(raw, isConsentState) && raw.ok ? raw.data : null);

  const change = (wanted: ConsentChange) => {
    if (gone) return;
    const sent: ConsentChange = {};
    if (wanted.telemetry !== undefined) sent.telemetry = !deps.lab && wanted.telemetry;
    if (wanted.crashReports !== undefined) sent.crashReports = !deps.lab && wanted.crashReports;
    if (sent.telemetry === false) statsOff = true;
    const mine = ++latest;
    void deps.ask({ v: 1, t: "consent.set", ...sent }).then(async (raw) => {
      const saved = reply(raw);
      if (saved) {
        if (mine === latest) adopt(saved);
        return;
      }
      // Not confirmed: show what the worker has, or else what it last confirmed.
      const read = reply(await deps.ask({ v: 1, t: "consent.get" }));
      if (mine === latest) adopt(read ?? confirmed);
    });
  };

  return {
    adopt,
    change,
    /** True while the player shares stats, as far as the worker confirmed. */
    sharesStats: () => !deps.lab && !gone && !statsOff && confirmed.telemetry,
    dispose: () => {
      gone = true;
    },
  };
};

export type ConsentClient = ReturnType<typeof createConsentClient>;
