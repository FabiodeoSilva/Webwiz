// Claims (docs/plans/H1.md, "Claims"): which document holds the game. A document ID
// says which document; its activation time says which came last. Pure: the
// coordinator runs it inside its queued task and writes what it returns.
import type { ActiveGame } from "@webwiz/protocol";

/** The holder fields of `activeGame`. */
export type Holder = Pick<ActiveGame, "tabId" | "documentId" | "epoch" | "ns" | "activation" | "state">;

/**
 * - `load`: a page reported itself (the relay's pageLoaded, or game.resume on a
 *   restore), at its activation time. Ordered against the holder's.
 * - `summon`: the player's click or shortcut, or "yes" to "Bring him here?": it
 *   always commits, at the click time.
 */
export type Claim = { kind: "load" | "summon"; tabId: number; documentId: string; activation: number };

export type ClaimDecision =
  /** A new holder: epoch + 1 and a namespace never used before. */
  | { kind: "commit"; holder: Holder }
  /** The holder again, at the same activation: nothing changes. */
  | { kind: "duplicate" }
  /** Not later than the holder: an obsolete document can't take authority back by arriving last. */
  | { kind: "superseded" };

/**
 * Decides a claim against the current holder (null: no game). `mint` returns a fresh
 * namespace; it's called only on a commit. A load from another tab is the caller's to
 * refuse before this (the relay's other-tab rule).
 */
export const decideClaim = (current: Holder | null, claim: Claim, mint: () => string): ClaimDecision => {
  if (claim.kind === "load" && current !== null) {
    if (claim.documentId === current.documentId && claim.activation === current.activation) return { kind: "duplicate" };
    if (!(claim.activation > current.activation)) return { kind: "superseded" };
  }
  return {
    kind: "commit",
    holder: {
      tabId: claim.tabId,
      documentId: claim.documentId,
      epoch: (current?.epoch ?? 0) + 1,
      ns: mint(),
      activation: claim.activation,
      state: claim.kind === "summon" ? "starting" : "transferring",
    },
  };
};
