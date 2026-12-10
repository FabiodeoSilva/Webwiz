// The Store as the game sees it (M2 S1, S2; ADR-011): the SaveAuthority interface
// over requests to the service worker, the only writer of storage (rule 6). Every
// reply is checked with protocol's hand-written guards (rule 7: no Zod in game.js);
// a reply that fails them, or none at all, reads as "stale", and the caller reads
// the record again.
import { isInventory, isRes, isRev, type Inventory, type Item, type Res, type SaveAuthority } from "@webwiz/protocol";

const STALE = { ok: false, error: "stale" } as const;

export const createStoreClient = (ask: (request: unknown) => Promise<unknown>): SaveAuthority => {
  const rev = async (request: unknown): Promise<Res<{ rev: number }>> => {
    const reply = await ask(request);
    return isRes(reply, isRev) ? reply : STALE;
  };
  return {
    async getInventory(): Promise<Res<Inventory>> {
      const reply = await ask({ v: 1, t: "inventory.get" });
      return isRes(reply, isInventory) ? reply : STALE;
    },
    addItem: (item: Item, expectedRev: number) => rev({ v: 1, t: "inventory.add", item, expectedRev }),
    removeItem: (itemId: string, expectedRev: number) => rev({ v: 1, t: "inventory.remove", itemId, expectedRev }),
    takeItem: (itemId: string, expectedRev: number) => rev({ v: 1, t: "inventory.take", itemId, expectedRev }),
    stowHeld: (expectedRev: number) => rev({ v: 1, t: "inventory.stow", expectedRev }),
    restHeld: (itemId: string) => rev({ v: 1, t: "inventory.rest", itemId }),
  };
};
