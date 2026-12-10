// Message router (extension doc, Sections 6.2 and 10.1). Every message is checked
// before anything else: it must come from this extension, from a tab showing a
// Wikipedia page, and match the schema. Zod is fine here: this is the service
// worker, never game.js (CLAUDE.md rule 7).
import type { Arrival, Elsewhere, GhostRuns, NoticeShown, Res, Shortcut } from "@webwiz/protocol";
import type { InventoryView } from "./inventory";
import { MetricSampleSchema, ReqSchema } from "@webwiz/protocol/schemas";
import { isWikipediaUrl, type Coordinator, type Sender } from "./coordinator";

export const handleMessage = async (raw: unknown, sender: Sender, runtimeId: string, coordinator: Coordinator): Promise<Res<Arrival | Elsewhere | NoticeShown | Shortcut | GhostRuns | InventoryView | { rev: number } | null>> => {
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
      case "game.resume":
        return { ok: true, data: await coordinator.gameResume(tabId, msg.page) };
      case "game.claim":
        return { ok: true, data: await coordinator.gameClaim(tabId, msg.confirm, msg.page) };
      case "notice.once":
        return { ok: true, data: { show: await coordinator.noticeOnce(msg.notice) } };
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
        // Kept only with consent to crash reports (Section 10.3), and sent at once.
        await coordinator.crash(msg.report);
        return { ok: true, data: null };
      case "consent.set":
        await coordinator.setConsent(msg.telemetry, msg.crashReports);
        return { ok: true, data: null };
      case "ghost.save":
        // Any of our game's tabs: a dismiss from the shortcut ends the record before the game saves its run.
        return (await coordinator.saveGhost(msg.run)) ? { ok: true, data: null } : { ok: false, error: "stale" };
      case "ghost.list":
        return { ok: true, data: { runs: await coordinator.ghostRuns(msg.page) } };
      case "telemetry.count": {
        // The game sends frame buckets only; the worker counts summons, carried items
        // and session lengths itself, so the game can't double them. Dropped without consent.
        const sample = MetricSampleSchema.safeParse({ metric: msg.metric, value: msg.value });
        if (!sample.success || sample.data.metric !== "frame_ms_bucket") return { ok: false, error: "invalid" };
        await coordinator.gameSample(sample.data);
        return { ok: true, data: null };
      }
      // The Store (M2 S1): writes from the active game's tab only, each at its expectedRev.
      case "inventory.get":
        return { ok: true, data: await coordinator.inventory.get() };
      case "inventory.add":
        return await coordinator.inventory.add(tabId, msg.item, msg.expectedRev);
      case "inventory.remove":
        return await coordinator.inventory.remove(tabId, msg.itemId, msg.expectedRev);
      case "inventory.take":
        return await coordinator.inventory.take(tabId, msg.itemId, msg.expectedRev);
      case "inventory.stow":
        return await coordinator.inventory.stow(tabId, msg.expectedRev);
      case "inventory.rest":
        return await coordinator.inventory.rest(tabId, msg.itemId);
      default:
        // Progress arrives later (its payload isn't specified yet).
        return { ok: false, error: "internal" };
    }
  } catch {
    return { ok: false, error: "internal" };
  }
};
