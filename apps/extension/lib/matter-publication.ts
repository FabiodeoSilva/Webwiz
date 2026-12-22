// S2: synchronous publication boundary for host-owned matter. The solver,
// source ledger and renderer remain separate authorities. No await, no room
// request, and no frame may occur inside this transaction.
export type MatterPublication = {
  /** Register compensation immediately after acquiring a resource. */
  undo(action: () => void): void;
};

/** Null or a thrown acquisition failure rolls back in reverse order.
 * Compensation failures are exceptional: attempt every remaining cleanup
 * and then let the existing game guard handle the first cleanup error. */
export const publishMatter = <T>(build: (tx: MatterPublication) => T | null): T | null => {
  const undo: (() => void)[] = [];
  let result: T | null = null;
  try {
    result = build({undo: action=>undo.push(action)});
  } catch {
    // A failed renderer or solver allocation is a refused publication, too.
    result = null;
  }
  if (result !== null) return result;
  let failed = false;
  let error: unknown;
  for (let i=undo.length-1;i>=0;i--) {
    try { undo[i]!(); } catch (e) { if (!failed) { failed=true; error=e; } }
  }
  if (failed) throw error;
  return null;
};
