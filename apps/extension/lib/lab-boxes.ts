// The lab's hitboxes (owner, draft 1): a dashed outline round every specimen, until a piece
// comes off it, and round every live piece, centred where the game says and turned with it.
// Document px throughout; the page draws them behind the room.

export type Rect = { x: number; y: number; w: number; h: number };
export type Box = Rect & { angle: number; live: boolean };
/** What the game's status says of a piece: its centre and angle while in the simulation. */
export type PieceAt = { obj: string; at: { x: number; y: number } | null; angle: number | null; size: { w: number; h: number } };

/** A piece first seen this close to a specimen came off it, px. */
const NEAR_PX = 24;
const near = (r: Rect, x: number, y: number) => x >= r.x - NEAR_PX && x <= r.x + r.w + NEAR_PX && y >= r.y - NEAR_PX && y <= r.y + r.h + NEAR_PX;

export const createBoxes = (specimens: readonly (Rect & { name: string })[]) => {
  const seen = new Set<string>();
  const disturbed = new Set<string>();
  return {
    /** The boxes to draw now, given the pieces the game reports. */
    draw: (pieces: readonly PieceAt[]): Box[] => {
      for (const p of pieces) {
        if (!p.at || seen.has(p.obj)) continue;
        seen.add(p.obj);
        // Only where it was first seen: a piece flying over another specimen doesn't disturb it.
        for (const s of specimens) if (near(s, p.at.x, p.at.y)) disturbed.add(s.name);
      }
      const still: Box[] = specimens.filter((s) => !disturbed.has(s.name)).map(({ x, y, w, h }) => ({ x, y, w, h, angle: 0, live: false }));
      const live: Box[] = pieces.flatMap((p) => p.at ? [{ x: p.at.x - p.size.w / 2, y: p.at.y - p.size.h / 2, w: p.size.w, h: p.size.h, angle: p.angle ?? 0, live: true }] : []);
      return [...still, ...live];
    },
  };
};
