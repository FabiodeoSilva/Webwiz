// Local source ownership. Range boundary identity (not screen rectangles or ObjectIds)
// is shared by ordinary grabs and temporary material. No DOM mutation or layout read.
export type SourceClaim =
  | { kind: "text"; ranges: readonly Range[] }
  | { kind: "element"; el: Element };

const ordered = (a: Range, aEnd: boolean, b: Range, bEnd: boolean): number => {
  const x = a.cloneRange();
  const y = b.cloneRange();
  x.collapse(!aEnd);
  y.collapse(!bEnd);
  return x.compareBoundaryPoints(0, y); // START_TO_START on collapsed ranges
};

export const rangesOverlap = (a: Range, b: Range): boolean => {
  if (a.collapsed || b.collapsed) return false;
  // The material path usually compares many single-text-node graphemes.
  // Avoid allocating four collapsed clones per comparison.
  if (a.startContainer === a.endContainer && b.startContainer === b.endContainer &&
      a.startContainer.nodeType === 3 && b.startContainer.nodeType === 3) {
    return a.startContainer === b.startContainer && a.startOffset < b.endOffset && b.startOffset < a.endOffset;
  }
  return a.startContainer.getRootNode() === b.startContainer.getRootNode() &&
    ordered(a, false, b, true) < 0 && ordered(b, false, a, true) < 0;
};

export const sameSource = (a: SourceClaim, b: SourceClaim): boolean => {
  if (a.kind === "element") return b.kind === "element" && a.el === b.el && a.el.isConnected;
  return b.kind === "text" && a.ranges.length === b.ranges.length &&
    a.ranges.every((r, i) => {
      const s = b.ranges[i]!;
      return r.startContainer.isConnected && r.endContainer.isConnected && !r.collapsed &&
        r.startContainer === s.startContainer && r.startOffset === s.startOffset &&
        r.endContainer === s.endContainer && r.endOffset === s.endOffset;
    });
};

export const sourcesOverlap = (a: SourceClaim, b: SourceClaim): boolean => {
  if (a.kind === "element" && b.kind === "element") return a.el.contains(b.el) || b.el.contains(a.el);
  if (a.kind === "text" && b.kind === "text") return a.ranges.some(r => b.ranges.some(s => rangesOverlap(r, s)));
  const el = a.kind === "element" ? a.el : b.kind === "element" ? b.el : null;
  const ranges = a.kind === "text" ? a.ranges : b.kind === "text" ? b.ranges : [];
  return el !== null && ranges.some(r => r.startContainer.getRootNode() === el.getRootNode() && r.intersectsNode(el));
};
