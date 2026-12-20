// Session diagnostics only. A long-lived page must not retain a record for every
// grab ever attempted. Keep the same 1,024-record scale as the command log.
import type { ObjectId } from "@webwiz/protocol";

export const GRAB_HISTORY_CAPACITY = 1024;
export type GrabRecord = { obj: ObjectId; kind: string; requestedAt: number; answeredAt: number | null; granted: boolean | null };

export const createGrabHistory = (capacity = GRAB_HISTORY_CAPACITY) => {
  if (!Number.isSafeInteger(capacity) || capacity < 1) throw new Error("invalid grab history capacity");
  const ring: GrabRecord[] = [];
  let total = 0;
  return {
    begin(obj: ObjectId, kind: string, requestedAt: number): GrabRecord {
      const record: GrabRecord = { obj, kind, requestedAt, answeredAt: null, granted: null };
      ring[total % capacity] = record;
      total++;
      // The outstanding callback owns this exact record, not its rotating slot.
      // A late answer to an evicted record must not mutate a newer entry.
      return record;
    },
    snapshot() {
      const next = total % capacity;
      const ordered = total <= capacity ? ring : [...ring.slice(next), ...ring.slice(0, next)];
      return { grabs: ordered.map(record => ({ ...record })), grabTotal: total, grabsDropped: total - ring.length };
    },
  };
};
