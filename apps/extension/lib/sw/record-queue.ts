// The write queue (extension doc, Section 7.2; owner decision D3). chrome.storage
// has no transactions, so every write to one record passes through this queue,
// one at a time, and read-check-write steps can't interleave inside this worker.
//
// The queue only orders. `rev` is the correctness mechanism: a write states the
// revision it was computed from, and a record that moved on in between (a write
// from outside the queue: another worker instance, a test, a future migration)
// is a conflict. A conflict re-reads and re-applies, at most MAX_RETRIES times,
// then the caller gets "stale". A caller that pins `expectedRev` (a game request,
// computed from what the game last saw) gets "stale" at once on a mismatch: the
// game re-reads, so re-applying here would act on a record it never saw.
//
// Limits: inside one worker the queue makes each write atomic. A write from
// outside it is caught when it lands before the read-back; one landing after the
// read-back, or one that stores exactly the same content, can't be told apart
// without transactions. There is one worker per extension, and only it writes.
//
// Nothing resolves "ok" before storage.set has resolved and the record reads back
// as written. The queue lives in the instance that creates it (the coordinator),
// never in a module-level variable: a worker that stops with writes still queued
// loses only writes nobody was told about.
import type { SessionArea } from "./active-game";

export const MAX_RETRIES = 3;

export type Versioned<T> = { rev: number; value: T };
export type WriteResult<T> = ({ ok: true } & Versioned<T> & { previous: T }) | { ok: false; reason: "stale"; current: Versioned<T> };

/** JSON with every object's keys sorted, for comparing records as data. */
const canonical = (x: unknown): string =>
  JSON.stringify(x, (_k, v: unknown) =>
    v !== null && typeof v === "object" && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Record<string, unknown>).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) : v,
  );

/** Returned by an update that wants no write: the record stays as it is, at its revision. */
export const UNCHANGED: unique symbol = Symbol("unchanged");

export type RecordCodec<T> = {
  key: string;
  /** The stored record as { rev, value }, or null when it's corrupt. Absent reads as `empty` at rev 0. */
  decode(raw: unknown): Versioned<T> | null;
  encode(record: Versioned<T>): unknown;
  empty: T;
};

export type RecordQueueOptions = {
  /**
   * Corrupt data is copied to `quarantine:<now()>` before the record resets
   * (Section 7.2), for records a player would miss (the inventory). Without it,
   * a corrupt record is only removed.
   */
  quarantineAt?: () => number;
};

export const QUARANTINE_PREFIX = "quarantine:";

export const createRecordQueue = <T>(area: SessionArea, codec: RecordCodec<T>, options: RecordQueueOptions = {}) => {
  let tail: Promise<unknown> = Promise.resolve();
  /**
   * Equal as data, whatever the key order: a codec's decode may put keys in its
   * schema's order, so an update that builds an object in another order must still
   * read back as itself (M2 S3: an item gaining `resting` was written, read back
   * "different", retried, and refused by its own second application).
   */
  const same = (a: unknown, b: unknown) => canonical(a) === canonical(b);

  const read = async (): Promise<Versioned<T>> => {
    const raw = (await area.get(codec.key))[codec.key];
    if (raw === undefined) return { rev: 0, value: codec.empty };
    const record = codec.decode(raw);
    if (record) return record;
    // Corrupt: removed rather than trusted (copied aside first, where asked). The next
    // write starts again from rev 0; nothing can still hold a revision of a record
    // nobody could read.
    if (options.quarantineAt) await area.set({ [`${QUARANTINE_PREFIX}${options.quarantineAt()}`]: raw });
    await area.remove(codec.key);
    return { rev: 0, value: codec.empty };
  };

  const attempt = async (update: (current: T, rev: number) => T | typeof UNCHANGED, expectedRev: number | undefined): Promise<WriteResult<T>> => {
    for (let tries = 0; ; tries++) {
      const current = await read();
      if (expectedRev !== undefined && current.rev !== expectedRev) return { ok: false, reason: "stale", current };
      const next = update(current.value, current.rev);
      if (next === UNCHANGED) return { ok: true, ...current, previous: current.value };
      const written: Versioned<T> = { rev: current.rev + 1, value: next };
      // Checked again right before the write: a write from outside the queue may
      // have landed while the update ran (it can't await, but the read could).
      const before = await read();
      if (before.rev === current.rev && same(before.value, current.value)) {
        await area.set({ [codec.key]: codec.encode(written) });
        const after = await read();
        if (after.rev === written.rev && same(after.value, written.value)) return { ok: true, ...written, previous: current.value };
      }
      if (tries >= MAX_RETRIES) return { ok: false, reason: "stale", current: await read() };
    }
  };

  /**
   * Applies `update` to the record's current value and writes the result at the
   * next revision (the update sees the current one). With `expectedRev`, only if the record is still at it.
   */
  const write = (update: (current: T, rev: number) => T | typeof UNCHANGED, expectedRev?: number): Promise<WriteResult<T>> => {
    const run = tail.then(() => attempt(update, expectedRev));
    tail = run.catch(() => undefined); // a failed write (storage threw) doesn't block the next
    return run;
  };

  /** The current record, after every write queued before this read. */
  const current = (): Promise<Versioned<T>> => {
    const run = tail.then(read);
    tail = run.catch(() => undefined);
    return run;
  };

  return { write, current };
};

export type RecordQueue<T> = ReturnType<typeof createRecordQueue<T>>;
