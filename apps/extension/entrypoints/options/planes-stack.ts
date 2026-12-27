// The planes stack (glove G4, owner, 2026-12-27: "a depth stack outside the pocket"): the five
// planes of ADR-031 from nearest to farthest, how many pieces are on each (and how many move),
// a switch to hide or show each plane's drawings, and the plane of what the glove is over.
// Lab only: hiding changes what is drawn, never the game. Moving a piece between planes by
// hand reaches the game and waits for the architect.
import type { DrawPlane } from "@webwiz/render";
import type { GameInstance } from "../../lib/game-instance";

export const STACK_PLANES: readonly DrawPlane[] = ["fore", "near", "play", "far", "back"];

type StackDeps = {
  t: (key: string) => string;
  game: () => GameInstance | undefined;
  /** The stack shows while the glove is on. */
  worn: () => boolean;
  /** The plane of the piece under the glove, if any. */
  hoverPlane: () => string | null;
};

export const mountPlanesStack = (ui: HTMLElement, d: StackDeps) => {
  const box = document.createElement("div");
  box.id = "planes-stack";
  box.className = "planes-stack";
  box.hidden = true;
  const head = document.createElement("div");
  head.className = "stack-head";
  head.textContent = d.t("labPlanesTitle");
  box.append(head);
  const shown = new Map<DrawPlane, boolean>(STACK_PLANES.map((p) => [p, true]));
  const rows = new Map<DrawPlane, { row: HTMLElement; count: HTMLElement; eye: HTMLButtonElement }>();
  for (const plane of STACK_PLANES) {
    const row = document.createElement("div");
    row.className = "stack-row";
    row.dataset.plane = plane;
    const name = document.createElement("span");
    name.className = "stack-name";
    name.textContent = d.t(`labPlane_${plane}`);
    const count = document.createElement("span");
    count.className = "stack-count";
    const eye = document.createElement("button");
    eye.type = "button";
    eye.className = "stack-eye";
    eye.addEventListener("click", () => {
      const on = !shown.get(plane);
      shown.set(plane, on);
      d.game()?.showPlane?.(plane, on);
      draw();
      eye.blur();
    });
    row.append(name, count, eye);
    box.append(row);
    rows.set(plane, { row, count, eye });
  }
  ui.append(box);

  const draw = () => {
    for (const [plane, r] of rows) {
      const on = shown.get(plane)!;
      r.eye.textContent = on ? "●" : "○";
      r.eye.setAttribute("aria-pressed", String(on));
      r.eye.setAttribute("aria-label", d.t(on ? "labPlaneHide" : "labPlaneShow").replace("{plane}", d.t(`labPlane_${plane}`)));
      r.row.classList.toggle("off", !on);
    }
  };
  draw();

  return {
    /** Counts from the game's status, and the glove's plane (called with the lab's 10 Hz update). */
    update(props: readonly { plane: string | null; at: { x: number; y: number } | null; sleeping: boolean }[]) {
      box.hidden = !d.worn();
      if (box.hidden) return;
      const here = d.hoverPlane();
      for (const [plane, r] of rows) {
        const on = props.filter((p) => p.plane === plane);
        const moving = on.filter((p) => p.at && !p.sleeping).length;
        r.count.textContent = moving ? `${on.length} · ${moving} ${d.t("labPlaneMoving")}` : String(on.length);
        r.row.classList.toggle("here", here === plane);
        r.row.classList.toggle("empty", on.length === 0);
      }
    },
    /** A new game draws every plane: the switches start over. */
    reset() {
      for (const p of STACK_PLANES) shown.set(p, true);
      draw();
    },
  };
};
