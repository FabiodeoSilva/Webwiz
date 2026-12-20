// A newly minted local object that was granted but never published must be returned
// through valid authority transitions. heal(held) is rejected by ADR-002.
import type { Anchor, GrabGranted, RoomAuthority } from "@webwiz/protocol";

export const returnUnpublishedGrab = async (room: RoomAuthority, grant: GrabGranted, anchor: Anchor): Promise<void> => {
  const settled = await room.settle({ obj: grant.obj, ownership: grant.ownership, rest: { on: anchor } });
  // Do not heal a different owner's object if the version was not ours any more.
  if (settled.ok) await room.heal({ obj: grant.obj });
};
