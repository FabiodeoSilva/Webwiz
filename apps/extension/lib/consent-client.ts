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
// - Turning stats off stops them at once and latches (R5): until the worker
//   acknowledges a later opt-in, stats stay off and the switch shows off, with "not
//   saved yet" and a retry while the worker still has them on.
// - Turning them on waits for the worker.
// - The lab never shares: whatever the player clicks, it asks for the switch off.
import { isConsentState, isRes, type ConsentChange, type ConsentState } from "@webwiz/protocol";

export type ConsentSwitches = { telemetry: boolean; crashReports: boolean };

export type ConsentClientDeps = {
  /** Sends a request to the worker; resolves to its reply, or null with no answer. */
  ask(request: unknown): Promise<unknown>;
  /** Shows the switches in the menu; `unsaved`: an opt-out the worker hasn't saved yet (R5). */
  show(state: ConsentSwitches, unsaved: boolean): void;
  lab: boolean;
};

export const createConsentClient = (deps: ConsentClientDeps) => {
  let confirmed: ConsentSwitches = { telemetry: false, crashReports: false };
  /**
   * The opt-out latch (R5): set the moment the player turns stats off, cleared only by
   * the worker's acknowledgment of a later opt-in. No failure, re-read, resume or
   * arrival clears it, so stats fail closed.
   */
  let optedOut = false;
  let latest = 0;
  /** The latest request that set the stats switch: only its acknowledgment may clear the latch. */
  let latestStats = 0;
  let gone = false;

  const shown = (): ConsentSwitches => ({ telemetry: !optedOut && confirmed.telemetry, crashReports: confirmed.crashReports });
  const render = () => deps.show(shown(), optedOut && confirmed.telemetry);

  /** The worker's consent, from game.ready, game.resume, a reply or a re-read. */
  const adopt = (state: ConsentState | ConsentSwitches) => {
    if (gone) return;
    confirmed = { telemetry: state.telemetry, crashReports: state.crashReports };
    render();
  };

  const reply = (raw: unknown): ConsentState | null => (isRes(raw, isConsentState) && raw.ok ? raw.data : null);

  const change = (wanted: ConsentChange) => {
    if (gone) return;
    const sent: ConsentChange = {};
    if (wanted.telemetry !== undefined) sent.telemetry = !deps.lab && wanted.telemetry;
    if (wanted.crashReports !== undefined) sent.crashReports = !deps.lab && wanted.crashReports;
    const mine = ++latest;
    if (sent.telemetry !== undefined) latestStats = mine;
    if (sent.telemetry === false && !optedOut) {
      optedOut = true; // stops now, before the worker answers
      render();
    }
    void deps.ask({ v: 1, t: "consent.set", ...sent }).then(async (raw) => {
      if (gone) return;
      const saved = reply(raw);
      if (saved) {
        if (sent.telemetry === true && saved.telemetry && mine === latestStats) optedOut = false;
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
    /** "Not saved yet": send the opt-out again. */
    retry: () => {
      if (!gone && optedOut) change({ telemetry: false });
    },
    /** True while the player shares stats, as far as the worker confirmed. */
    sharesStats: () => !deps.lab && !gone && !optedOut && confirmed.telemetry,
    dispose: () => {
      gone = true;
    },
  };
};

export type ConsentClient = ReturnType<typeof createConsentClient>;
