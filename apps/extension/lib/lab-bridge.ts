// The manual physics lab has its own ephemeral authority. The production
// message router and storage are not involved. Reuse the protocol's real
// Store decision function so ordinary grabs and bag operations still obey
// the same revision/retry semantics, but no test item can escape this page.
import type { Bridge } from "@webwiz/platform";
import { decideOp, handOf, isInventory, isItem, isNamespace, type Arrival, type OpPayload, type StoreRecord } from "@webwiz/protocol";

const invalid = { ok: false, error: "invalid" } as const;
const ok = <T>(data: T) => ({ ok: true as const, data });
const object = (x: unknown): x is Record<string, unknown> => typeof x === "object" && x !== null;
const integer = (x: unknown): x is number => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;
const payload = (x: unknown): x is OpPayload => {
  if (!object(x)) return false;
  switch (x.kind) {
    case "hand": return x.item === null || isItem(x.item);
    case "rest": return typeof x.itemId === "string";
    case "add": return integer(x.expectedRev) && isItem(x.item);
    case "take": case "remove": return integer(x.expectedRev) && typeof x.itemId === "string";
    case "stow": return integer(x.expectedRev);
    default: return false;
  }
};

export const createLabBridge = (ns: string): Bridge => {
  if (!isNamespace(ns)) throw new Error("invalid lab namespace");
  let record: StoreRecord = { rev: 0, items: [], ops: [], hw: {} };
  let active = false;
  const arrival = (): Arrival => ({
    held: handOf(record.items) ?? null, ns,
    consent: { asked: true, telemetry: false, crashReports: false }, keptInHand: false,
  });
  return {
    alive: () => true,
    listen: () => () => undefined,
    send: async (raw) => {
      if (!object(raw) || raw.v !== 1) return invalid;
      switch (raw.t) {
        case "game.ready": active = true; return ok(arrival());
        case "game.resume": return ok(active ? arrival() : null);
        case "game.toggle": active = false; return ok(null);
        case "game.shortcut": return ok({ shortcut: "" });
        case "notice.once": return ok({ show: false });
        case "ghost.list": return ok({ runs: [] });
        // The lab never records or transmits consent, metrics, crashes or runs.
        // Consent reads as both switches off, whatever the lab asks (R3: the game shows the reply).
        case "consent.set": case "consent.get": return ok({ telemetry: false, crashReports: false, asked: true });
        case "telemetry.count": case "crash.report": case "ghost.save": return ok(null);
        case "inventory.get": return ok({ rev: record.rev, items: structuredClone(record.items) });
        case "store.op": {
          if (!active || !isNamespace(raw.ns) || !integer(raw.seq) || raw.seq < 1 || !payload(raw.payload)) return invalid;
          const next = decideOp(record, ns, { ns: raw.ns, seq: raw.seq, payload: structuredClone(raw.payload) });
          if (next.write && !isInventory({ rev: next.write.rev, items: next.write.items })) return invalid;
          if (next.write) record = next.write;
          return ok(structuredClone(next.reply));
        }
        // No cross-tab claims, real article navigation or requests to the worker.
        default: return invalid;
      }
    },
  };
};
