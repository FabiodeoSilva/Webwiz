import type { Level } from "@webwiz/sim";

// Stable indices matter: contacts and enemy state point at the old IDs.
// Only a complete, source-identical scan may reuse them.
export const sameLayout = (a: Level, b: Level): boolean =>
  a.width === b.width && a.height === b.height && a.contentEmPx === b.contentEmPx &&
  a.platforms.length === b.platforms.length && a.solids.length === b.solids.length &&
  a.platforms.every((p, i) => {
    const q = b.platforms[i]!;
    return p.source === q.source && p.blockId === q.blockId && p.kind === q.kind &&
      p.charStart === q.charStart && p.charEnd === q.charEnd &&
      p.x0 === q.x0 && p.x1 === q.x1 && p.y === q.y;
  }) &&
  a.solids.every((s, i) => {
    const t = b.solids[i]!;
    return s.source === t.source && s.blockId === t.blockId &&
      s.x === t.x && s.y === t.y && s.w === t.w && s.h === t.h;
  });
