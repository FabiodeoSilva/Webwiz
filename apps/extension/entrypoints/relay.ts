import { defineUnlistedScript } from "wxt/utils/define-unlisted-script";

// The relay (ADR-016): registered at runtime only while a game is active. It tells
// the service worker that a Wikipedia page loaded, and nothing else: no page
// content, no state, no imports. It must stay under 1 KB (bundle gate).
// Content scripts don't run again on a page restored from the back/forward cache,
// so it reports that case on pageshow (Section 7.4).
export default defineUnlistedScript(() => {
  const runtime = (globalThis as unknown as { chrome?: { runtime?: { id?: string; sendMessage(m: unknown): Promise<unknown> } } })
    .chrome?.runtime;
  const send = () => {
    if (runtime?.id) runtime.sendMessage({ v: 1, t: "relay.pageLoaded" }).catch(() => undefined);
  };
  send();
  addEventListener("pageshow", (event) => {
    if ((event as PageTransitionEvent).persisted) send();
  });
});
