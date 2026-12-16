// Local lifecycle for the one provisional player-support impact. No layout,
// rendering, timers or saved state. Only the exact solver event, then the exact
// source transaction, may authorize the controller to restore fall momentum.
import type { PieceBreak } from "@webwiz/sim";

type Load = { id: number; phase: "armed" | "fracturing" | "committed" | "refused" };

export const createSupportLoad = () => {
  let load: Load | null = null;
  return {
    arm(id: number | null) {
      load = id === null ? null : { id, phase: "armed" };
    },
    solved(breaks: readonly PieceBreak[]) {
      if (load?.phase !== "armed") return;
      const id = load.id;
      load.phase = breaks.some(b => b.kind === "page" && b.piece.id === id) ? "fracturing" : "refused";
    },
    resolve(id: number, committed: boolean) {
      if (load?.id !== id || load.phase !== "fracturing") return;
      load.phase = committed ? "committed" : "refused";
    },
    take(): { id: number; committed: boolean } | null {
      if (!load || load.phase === "armed" || load.phase === "fracturing") return null;
      const result = { id: load.id, committed: load.phase === "committed" };
      load = null;
      return result;
    },
    clear() { load = null; },
  };
};
