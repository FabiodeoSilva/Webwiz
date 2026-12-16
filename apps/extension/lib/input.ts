// Keyboard rules (extension doc, Section 5.11): bound keys are ours while playing,
// except while focus is in a text field, select or editable region, such as the
// wiki's search box.
// Escape pauses and opens the pause menu, and resumes from it (M1 PR F, Section 2.3).

import type { Action } from "@webwiz/content";
import type { Command } from "@webwiz/protocol";

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

export const isTyping = (active: Element | null): boolean => {
  if (!active) return false;
  if (EDITABLE_TAGS.has(active.tagName.toUpperCase())) return true;
  const editable = active.closest("[contenteditable]");
  return !!editable && editable.getAttribute("contenteditable")?.toLowerCase() !== "false";
};

export const isPauseKey = (event: { key: string; isComposing?: boolean }, active: Element | null): boolean =>
  event.key === "Escape" && !event.isComposing && !isTyping(active);

/** I (M2 S2): opens or closes the bag, or stows what's held; as a bound key, never while typing or with a modifier. */
export const isBagKey = (
  event: { code: string; repeat?: boolean; isComposing?: boolean; ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean },
  active: Element | null,
  bindings: Readonly<Record<string, Action>>,
): boolean =>
  bindings[event.code] === "bag" && !event.repeat && !event.isComposing && !event.ctrlKey && !event.altKey && !event.metaKey && !isTyping(active);

/**
 * Keys → commands. Each key event updates which actions are held; a change in
 * the derived input (direction, jump, down: the sim's crouch command, which only
 * drops through) queues a command at once, so a tap
 * that starts and ends within one frame still reaches the sim. drain() hands the
 * queue to the next fixed step.
 */
export const createKeyInput = (bindings: Readonly<Record<string, Action>>) => {
  const held = new Map<string, Action>(); // code → action, for keys down now
  const directions: ("left" | "right")[] = []; // held directions, last pressed last
  let current = { x: 0 as -1 | 0 | 1, jump: false, crouch: false, sprint: false, low: false };
  let queue: Command[] = [];

  const sync = () => {
    const holding = (a: Action) => [...held.values()].includes(a);
    const last = directions.at(-1);
    const next = {
      x: (last === "left" ? -1 : last === "right" ? 1 : 0) as -1 | 0 | 1,
      jump: holding("jump"),
      crouch: holding("drop"),
      sprint: holding("sprint"),
      low: holding("crouch"),
    };
    if (next.x !== current.x) queue.push({ t: "move", x: next.x });
    if (next.jump !== current.jump) queue.push({ t: "jump", down: next.jump });
    if (next.crouch !== current.crouch) queue.push({ t: "crouch", down: next.crouch });
    if (next.sprint !== current.sprint) queue.push({ t: "sprint", down: next.sprint });
    if (next.low !== current.low) queue.push({ t: "low", down: next.low });
    current = next;
  };

  return {
    /** A key went down or up; returns its action, or null if it isn't bound (the page keeps it). */
    key(code: string, down: boolean): Action | null {
      const action = bindings[code] ?? null;
      if (!action) return null;
      if (down && !held.has(code)) {
        held.set(code, action);
        if (action === "kick") queue.push({ t: "kick" });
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
      queue = queue.filter(c => c.t !== "kick");
      held.clear();
      directions.length = 0;
      sync();
    },
    /** Explicit navigation takes priority; discard only queued physical kicks. */
    clearKick(): void { queue = queue.filter(c => c.t !== "kick"); },
    drain(): Command[] {
      const out = queue;
      queue = [];
      return out;
    },
  };
};

export type KeyInput = ReturnType<typeof createKeyInput>;
