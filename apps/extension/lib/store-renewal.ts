// How often the game may renew its Store claim after the session suspends (R1; architect,
// 12-30, on group R): at most once per RENEW_EVERY_MS. Past that the session stays suspended
// (saving has stopped for this game) and the player hears of it once.

export const RENEW_EVERY_MS = 30_000;

/** `renew`: ask for a fresh claim. `stuck`: stay suspended and tell the player. `quiet`: stay suspended, already told. */
export type RenewalStep = "renew" | "stuck" | "quiet";

export const createRenewal = (now: () => number) => {
  let last = Number.NEGATIVE_INFINITY;
  let told = false;
  return {
    next: (): RenewalStep => {
      const t = now();
      if (t - last >= RENEW_EVERY_MS) {
        last = t;
        return "renew";
      }
      if (told) return "quiet";
      told = true;
      return "stuck";
    },
  };
};
