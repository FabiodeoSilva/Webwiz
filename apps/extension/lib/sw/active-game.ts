// The activeGame record (extension doc, Section 6.3) in storage.session, which
// content scripts can't read. Only the service worker writes it (CLAUDE.md rule 6),
// through the write queue (Section 7.2): stored as { rev, game }, where `rev` rises
// on every write and ending the game stores `game: null`.
// Every read is validated; a corrupt record is removed rather than trusted.
import type { ActiveGame } from "@webwiz/protocol";
import { ActiveGameRecordSchema } from "@webwiz/protocol/schemas";
import { createRecordQueue, type RecordCodec } from "./record-queue";

export const ACTIVE_GAME_KEY = "activeGame";

export type SessionArea = {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
};

const codec: RecordCodec<ActiveGame | null> = {
  key: ACTIVE_GAME_KEY,
  decode: (raw) => {
    const parsed = ActiveGameRecordSchema.safeParse(raw);
    return parsed.success ? { rev: parsed.data.rev, value: parsed.data.game } : null;
  },
  encode: ({ rev, value }) => ({ rev, game: value }),
  empty: null,
};

/** The coordinator's queue for activeGame: one per coordinator instance, never module-level. */
export const createActiveGameStore = (area: SessionArea) => createRecordQueue(area, codec);
export type ActiveGameStore = ReturnType<typeof createActiveGameStore>;

/** A one-off read outside the queue (end-to-end hooks). */
export const readActiveGame = async (area: SessionArea): Promise<ActiveGame | null> => {
  const raw = (await area.get(ACTIVE_GAME_KEY))[ACTIVE_GAME_KEY];
  return raw === undefined ? null : (codec.decode(raw)?.value ?? null);
};
