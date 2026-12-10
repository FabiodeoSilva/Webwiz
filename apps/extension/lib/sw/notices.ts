// Notices shown once per profile (M2 N3; Section 7.1). `notices` in local storage
// lists the ones already shown; the record changes only through its write queue,
// which lives in this instance (CLAUDE.md rule 6). The list is closed (NOTICES in
// protocol), so the record holds no page data.
import type { Notice } from "@webwiz/protocol";
import { NoticesRecordSchema } from "@webwiz/protocol/schemas";
import type { SessionArea } from "./active-game";
import { createRecordQueue, UNCHANGED, type RecordCodec } from "./record-queue";

export const NOTICES_KEY = "notices";

const codec: RecordCodec<Notice[]> = {
  key: NOTICES_KEY,
  decode: (raw) => {
    const parsed = NoticesRecordSchema.safeParse(raw);
    return parsed.success ? { rev: parsed.data.rev, value: parsed.data.shown } : null;
  },
  encode: ({ rev, value }) => ({ rev, shown: value }),
  empty: [],
};

export const createNotices = (local: SessionArea) => {
  const store = createRecordQueue(local, codec);
  return {
    /**
     * True the first time only: the notice is marked shown in the same write, so two
     * tabs asking at once get one true between them.
     */
    async once(notice: Notice): Promise<boolean> {
      let first = false;
      const res = await store.write((shown) => {
        first = !shown.includes(notice); // set on every try: a retry may find it shown meanwhile
        return first ? [...shown, notice] : UNCHANGED;
      });
      return res.ok && first;
    },
  };
};
