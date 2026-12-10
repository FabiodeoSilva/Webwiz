// Message router (extension doc, Sections 6.2 and 10.1). Every message is checked
// before anything else: it must come from this extension, from a tab showing a
// Wikipedia page, and match the schema. Zod is fine here: this is the service
// worker, never game.js (CLAUDE.md rule 7).
import type { Arrival, Res, Shortcut } from "@webwiz/protocol";
import { ReqSchema } from "@webwiz/protocol/schemas";
import { isWikipediaUrl, type Coordinator, type Sender } from "./coordinator";

export const handleMessage = async (raw: unknown, sender: Sender, runtimeId: string, coordinator: Coordinator): Promise<Res<Arrival | Shortcut | null>> => {
  const tabId = sender.tab?.id;
  if (sender.id !== runtimeId || tabId === undefined || !isWikipediaUrl(sender.url ?? sender.tab?.url)) {
    return { ok: false, error: "invalid" };
  }
  const parsed = ReqSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "invalid" };
  const msg = parsed.data;
  try {
    switch (msg.t) {
      case "game.ready":
        return { ok: true, data: await coordinator.gameReady(tabId, msg.page) };
      case "game.linkUsed":
        return (await coordinator.linkUsed(tabId, msg.linkText, msg.held)) ? { ok: true, data: null } : { ok: false, error: "stale" };
      case "game.held":
        return (await coordinator.held(tabId, msg.held)) ? { ok: true, data: null } : { ok: false, error: "stale" };
      case "game.toggle":
        await coordinator.gameDismissed(tabId);
        return { ok: true, data: null };
      case "game.shortcut":
        return { ok: true, data: { shortcut: await coordinator.shortcut() } };
      case "page.style":
        return (await coordinator.pageStyle(tabId, msg.hidden, msg.previous)) ? { ok: true, data: null } : { ok: false, error: "stale" };
      case "relay.pageLoaded":
        // stale: no game is active, so that page's relay stops listening (ADR-016).
        return (await coordinator.relayPageLoaded(sender)) ? { ok: true, data: null } : { ok: false, error: "stale" };
      case "crash.report":
        // Sent only with consent (Section 10.3). Consent is stored with the Store
        // (slice 4) and nothing sends reports anywhere yet, so every report is dropped.
        return { ok: true, data: null };
      default:
        // Inventory, progress, telemetry and consent arrive with the Store (slice 4) and telemetry (M1).
        return { ok: false, error: "internal" };
    }
  } catch {
    return { ok: false, error: "internal" };
  }
};
