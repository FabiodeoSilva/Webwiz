import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";
import { GAME_ENDED_KEY, GAME_INSTANCE_KEY } from "../lib/game-instance";

// The relay (ADR-016): registered at runtime only while a game is active. It tells
// the service worker that a Wikipedia page loaded, and nothing else: no page
// content, no state. It must stay under 1 KB (bundle gate).
// - Content scripts don't run again on a page restored from the back/forward
//   cache, so it also reports that case on pageshow (Section 7.4).
// - The worker also injects it into the page a game starts in, which loaded
//   before the registration. A page already running a game, or whose game just
//   ended, has nothing to report on load; only its later restores count.
// - Once the worker answers "stale" (no game active), it stops listening, so a
//   page from a finished game wakes the worker once at most.
// - It runs once per page, however often it's injected.
const RELAY_KEY = "__webwizRelay";

export default defineUnlistedScript(() => {
  const world = globalThis as unknown as Record<string, unknown> & {
    chrome?: { runtime?: { id?: string; sendMessage(m: unknown): Promise<unknown> } };
  };
  if (world[RELAY_KEY]) return;
  world[RELAY_KEY] = true;
  const runtime = world.chrome?.runtime;
  // `at` is the page's activation (H1, "Claims"): when it became the page shown. A
  // restore reports its pageshow time, as game.resume does; a load, the time it
  // reports (after DOMContentLoaded, without waiting for the load event).
  const onShow = (event: Event) => {
    if ((event as PageTransitionEvent).persisted) send(performance.timeOrigin + event.timeStamp);
  };
  const send = (at: number) => {
    if (!runtime?.id) return;
    runtime.sendMessage({ v: 1, t: "relay.pageLoaded", at }).then((reply) => {
      if ((reply as { error?: unknown } | undefined)?.error === "stale") removeEventListener("pageshow", onShow);
    }, () => undefined);
  };
  const loaded = () => send(performance.timeOrigin + performance.now());
  // A prerendered page reports once the player sees it: a report while prerendering is refused.
  if (!world[GAME_INSTANCE_KEY] && !world[GAME_ENDED_KEY]) {
    if ((document as Document & { prerendering?: boolean }).prerendering) document.addEventListener("prerenderingchange", loaded, { once: true });
    else loaded();
  }
  addEventListener("pageshow", onShow);
});
