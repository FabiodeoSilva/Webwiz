// The activeGame record (extension doc, Section 6.3) in storage.session, which
// content scripts can't read. Only the service worker writes it (CLAUDE.md rule 6).
// Every read is validated; a corrupt record is removed rather than trusted.
import type { ActiveGame } from "@webwiz/protocol";
import { ActiveGameSchema } from "@webwiz/protocol/schemas";

const KEY = "activeGame";

export type SessionArea = {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
  remove(key: string): Promise<void>;
};

export const readActiveGame = async (area: SessionArea): Promise<ActiveGame | null> => {
  const raw = (await area.get(KEY))[KEY];
  if (raw === undefined) return null;
  const parsed = ActiveGameSchema.safeParse(raw);
  if (parsed.success) return parsed.data;
  await area.remove(KEY);
  return null;
};

export const writeActiveGame = (area: SessionArea, game: ActiveGame): Promise<void> => area.set({ [KEY]: game });

export const clearActiveGame = (area: SessionArea): Promise<void> => area.remove(KEY);
