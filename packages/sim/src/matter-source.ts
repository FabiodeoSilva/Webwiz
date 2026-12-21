// Semantic Matter S0: source identity is independent of body identity and
// solver activation. Half-open spans use source-local coordinates: normalized
// UTF-16 offsets, fractional strokes, or numbered surface tiles.
export type MatterSourceSpan = Readonly<{ block: string; start: number; end: number }>;
export type MatterSourceSlice = MatterSourceSpan & { owner: string | null };

export const validSourceSpan = (s: MatterSourceSpan): boolean =>
  s.block.length > 0 && Number.isFinite(s.start) && Number.isFinite(s.end) && s.start >= 0 && s.end > s.start;
export const sourceOverlap = (a: MatterSourceSpan, b: MatterSourceSpan): boolean =>
  a.block === b.block && a.start < b.end && b.start < a.end;
const sameSpan = (a: MatterSourceSpan, b: MatterSourceSpan): boolean =>
  a.block === b.block && a.start === b.start && a.end === b.end;

/** Sparse displacement authority. Unclaimed matter remains with the document.
 * Preserve exact atom boundaries so a split can transfer individual spans. */
export const createSourceOwnership = () => {
  const claims = new Map<string, MatterSourceSpan[]>();
  const ownerOf = (span: MatterSourceSpan): string | null => {
    for (const [owner, list] of claims) if (list.some((s) => sourceOverlap(s, span))) return owner;
    return null;
  };
  /** Read projection including unclaimed gaps, without allocating dormant
   * records for the rest of the page. Results are in source order. */
  const partition = (span: MatterSourceSpan): MatterSourceSlice[] => {
    if (!validSourceSpan(span)) return [];
    const owned: MatterSourceSlice[] = [];
    for (const [owner, list] of claims) for (const s of list) {
      if (sourceOverlap(s, span)) owned.push({ block: span.block, start: Math.max(s.start,span.start), end: Math.min(s.end,span.end), owner });
    }
    owned.sort((a,b) => a.start-b.start || a.end-b.end);
    const result: MatterSourceSlice[] = [];
    let cursor = span.start;
    for (const s of owned) {
      if (cursor < s.start) result.push({ block:span.block,start:cursor,end:s.start,owner:null });
      result.push(s);
      cursor = s.end;
    }
    if (cursor < span.end) result.push({ block:span.block,start:cursor,end:span.end,owner:null });
    return result;
  };
  return {
    ownerOf, partition,
    /** Preflight all spans. Exact retries are idempotent; overlapping
     * subdivisions, even under one owner, are not a second claim.
     * The synchronous commit must not mutate this ownership store. */
    claim(owner: string, intervals: readonly MatterSourceSpan[], commit?: () => boolean): boolean {
      if (!owner || !intervals.length) return false;
      const previous = claims.get(owner);
      const next = [...(previous ?? [])];
      for (const s of intervals) {
        if (!validSourceSpan(s)) return false;
        const held = ownerOf(s);
        if (held !== null && held !== owner) return false;
        if (next.some((x) => sameSpan(x,s))) continue;
        if (next.some((x) => sourceOverlap(x,s))) return false;
        next.push({ ...s });
      }
      claims.set(owner,next);
      let accepted = false;
      try {
        accepted = commit?.() ?? true;
        return accepted;
      } finally {
        if (!accepted) {
          if (previous) claims.set(owner,previous);
          else claims.delete(owner);
        }
      }
    },
    /** Transfer whole spans when a compound splits. No empty owner records. */
    move(from: string, to: string, which: (span: MatterSourceSpan) => boolean): void {
      if (from === to || !to) return;
      const list = claims.get(from);
      if (!list) return;
      const moving: MatterSourceSpan[] = [], staying: MatterSourceSpan[] = [];
      for (const s of list) (which(s) ? moving : staying).push(s);
      if (!moving.length) return;
      if (staying.length) claims.set(from,staying);
      else claims.delete(from);
      claims.set(to,[...(claims.get(to) ?? []),...moving]);
    },
    release(owner: string): void { claims.delete(owner); },
    clear(): void { claims.clear(); },
    size: () => claims.size,
  };
};
export type MatterSourceOwnership = ReturnType<typeof createSourceOwnership>;
