// Keyboard rules (extension doc, Section 5.11): bound keys are ours while playing,
// except while focus is in a text field, select or editable region, such as the
// wiki's search box.
// Skeleton slice 1 has no pause menu, so Escape dismisses (CLAUDE.md, F0); it
// becomes "pause" when the pause menu lands (Section 2.3).

import type { Action } from "@webwiz/content";
import type { Command } from "@webwiz/protocol";

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

export const isTyping = (active: Element | null): boolean => {
  if (!active) return false;
  if (EDITABLE_TAGS.has(active.tagName.toUpperCase())) return true;
  const editable = active.closest("[contenteditable]");
  return !!editable && editable.getAttribute("contenteditable")?.toLowerCase() !== "false";
};

export const isDismissKey = (event: { key: string; isComposing?: boolean }, active: Element | null): boolean =>
  event.key === "Escape" && !event.isComposing && !isTyping(active);

/**
 * Keys → commands. Each key event updates which actions are held; a change in
 * the derived input (direction, jump, crouch) queues a command at once, so a tap
 * that starts and ends within one frame still reaches the sim. drain() hands the
 * queue to the next fixed step.
 */
export const createKeyInput = (bindings: Readonly<Record<string, Action>>) => {
  const held = new Map<string, Action>(); // code → action, for keys down now
  const directions: ("left" | "right")[] = []; // held directions, last pressed last
  let current = { x: 0 as -1 | 0 | 1, jump: false, crouch: false };
  let queue: Command[] = [];

  const sync = () => {
    const holding = (a: Action) => [...held.values()].includes(a);
    const last = directions.at(-1);
    const next = { x: (last === "left" ? -1 : last === "right" ? 1 : 0) as -1 | 0 | 1, jump: holding("jump"), crouch: holding("crouch") };
    if (next.x !== current.x) queue.push({ t: "move", x: next.x });
    if (next.jump !== current.jump) queue.push({ t: "jump", down: next.jump });
    if (next.crouch !== current.crouch) queue.push({ t: "crouch", down: next.crouch });
    current = next;
  };

  return {
    /** A key went down or up; returns its action, or null if it isn't bound (the page keeps it). */
    key(code: string, down: boolean): Action | null {
      const action = bindings[code] ?? null;
      if (!action) return null;
      if (down && !held.has(code)) {
        held.set(code, action);
        if (action === "grab") queue.push({ t: "grab" }); // a press, not a held state
        if (action === "left" || action === "right") directions.push(action);
      } else if (!down && held.has(code)) {
        held.delete(code);
        if (action === "left" || action === "right") {
          const stillHeld = [...held.values()].includes(action);
          if (!stillHeld) directions.splice(0, directions.length, ...directions.filter((d) => d !== action));
        }
      }
      sync();
      return action;
    },
    /** Every key up: the window lost focus, or the game paused. */
    releaseAll(): void {
      held.clear();
      directions.length = 0;
      sync();
    },
    drain(): Command[] {
      const out = queue;
      queue = [];
      return out;
    },
  };
};

export type KeyInput = ReturnType<typeof createKeyInput>;

type Held = { x: -1 | 0 | 1; jump: boolean; crouch: boolean };

/**
 * The keys held when the grab key was pressed, from the held state before this step
 * and the commands queued before the press: a crouch tapped together with the press
 * (both in one frame) still makes a drop. Null when there's no press.
 */
export const heldAtGrab = (before: Held, commands: readonly Command[]): Held | null => {
  const held = { ...before };
  for (const c of commands) {
    if (c.t === "grab") return held;
    if (c.t === "move") held.x = c.x;
    else if (c.t === "crouch") held.crouch = c.down;
    else if (c.t === "jump") held.jump = c.down;
  }
  return null;
};
