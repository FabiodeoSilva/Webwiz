// Keyboard ownership (Section 5.11): a physical press belongs to play only while
// eligible. A release or auto-repeat cannot acquire a key on its own. Tab stays
// with the page. Escape and the bag are routed by game.ts, not by the sim.
import type { Action } from "@webwiz/content";
import type { Command } from "@webwiz/protocol";

const EDITABLE_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);
const EDITABLE_ROLES = new Set(["textbox", "searchbox", "combobox", "spinbutton"]);

export const isTyping = (active: Element | null): boolean => {
  if (!active) return false;
  if (active.ownerDocument?.designMode?.toLowerCase() === "on") return true;
  if (EDITABLE_TAGS.has(active.tagName.toUpperCase())) return true;
  if (EDITABLE_ROLES.has(active.getAttribute("role")?.toLowerCase() ?? "")) return true;
  // An invalid contenteditable value inherits, not an implicit true. A nested
  // explicit false is a real boundary; plaintext-only and the empty value edit.
  for (let edit = active.closest("[contenteditable]"); edit; edit = edit.parentElement?.closest("[contenteditable]") ?? null) {
    const value = edit.getAttribute("contenteditable")?.toLowerCase();
    if (value === "false") return false;
    if (value === "" || value === "true" || value === "plaintext-only") return true;
  }
  return false;
};

/** At an open shadow boundary the active element is the host; the composed origin
 * tells us when the real focused control is an editor. Closed roots stay opaque. */
export const keyOrigin = (event: Pick<Event, "composedPath">, active: Element | null): Element | null =>
  (event.composedPath().find(n => (n as Node).nodeType === 1) as Element | undefined) ?? active;

export const typingEvent = (event: Pick<Event, "composedPath">, active: Element | null): boolean =>
  isTyping(keyOrigin(event, active)) || isTyping(active);

// Keep native activation/navigation available after Tab reaches a page control.
const NATIVE_CONTROL = "a[href],button,summary,audio[controls],video[controls],[role=button],[role=link],[role=slider],[role=checkbox],[role=radio],[role=switch],[role=tab],[role=menuitem]";
export const nativeControl = (el: Element | null): boolean => !!el?.closest(NATIVE_CONTROL);
const NATIVE_KEYS = new Set(["Space", "Enter", "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown", "Home", "End", "PageUp", "PageDown"]);
export const nativeControlKey = (code: string, el: Element | null): boolean => NATIVE_KEYS.has(code) && nativeControl(el);

type KeyIntent = {
  key?: string; code?: string; repeat?: boolean; isComposing?: boolean; keyCode?: number;
  ctrlKey?: boolean; altKey?: boolean; metaKey?: boolean; shiftKey?: boolean;
};
export const browserOrImeKey = (e: KeyIntent): boolean =>
  !!(e.ctrlKey || e.altKey || e.metaKey || e.isComposing || e.keyCode === 229 || e.key === "Process");

/** Escape remains the modal toggle; modified Escape (including Shift+Esc) is the browser's.
 * A repeat is still a reserved modal key, but the caller must not toggle again. */
export const isPauseKey = (event: KeyIntent, active: Element | null): boolean =>
  event.key === "Escape" && !event.shiftKey && !browserOrImeKey(event) && !isTyping(active);

/** Bag ownership, including auto-repeat: consume the modal key without toggling. */
export const bagKeyIntent = (
  event: KeyIntent, active: Element | null, bindings: Readonly<Record<string, Action>>,
): boolean =>
  event.code !== undefined && bindings[event.code] === "bag" && !browserOrImeKey(event) && !isTyping(active);

/** Existing action predicate: only a fresh I press can open, close or stow. */
export const isBagKey = (event: KeyIntent, active: Element | null, bindings: Readonly<Record<string, Action>>): boolean =>
  !event.repeat && bagKeyIntent(event, active, bindings);

type HeldState = { x: -1 | 0 | 1; jump: boolean; crouch: boolean; sprint: boolean; low: boolean };
const neutral = (): HeldState => ({ x: 0, jump: false, crouch: false, sprint: false, low: false });

/**
 * Keys → commands. Every normal tap is retained even within one frame. Only
 * commands not yet consumed are discarded on ownership loss; the next fixed
 * step receives releases for precisely the state it last consumed.
 */
export const createKeyInput = (bindings: Readonly<Record<string, Action>>) => {
  const held = new Map<string, Action>(); // insertion order = physical press priority
  let current = neutral();
  let delivered = neutral();
  let queue: Command[] = [];

  const sync = () => {
    const actions = [...held.values()];
    let last: Action | undefined;
    for (const a of actions) if (a === "left" || a === "right") last = a;
    const next: HeldState = {
      x: last === "left" ? -1 : last === "right" ? 1 : 0,
      jump: actions.includes("jump"),
      crouch: actions.includes("drop"),
      sprint: actions.includes("sprint"),
      low: actions.includes("crouch"),
    };
    if (next.x !== current.x) queue.push({ t: "move", x: next.x });
    if (next.jump !== current.jump) queue.push({ t: "jump", down: next.jump });
    if (next.crouch !== current.crouch) queue.push({ t: "crouch", down: next.crouch });
    if (next.sprint !== current.sprint) queue.push({ t: "sprint", down: next.sprint });
    if (next.low !== current.low) queue.push({ t: "low", down: next.low });
    current = next;
  };

  return {
    /** The action whose physical press play owns, if any. */
    owns(code: string): boolean { return held.has(code); },
    /** Whether a key for `action` is down now (B3: a refused lift strains while E is held). */
    holding(action: Action): boolean { return [...held.values()].includes(action); },
    key(code: string, down: boolean, repeat = false): Action | null {
      const owned = held.get(code);
      if (!down) {
        if (owned === undefined) return null; // its keydown was never ours
        held.delete(code);
        sync();
        return owned;
      }
      if (owned !== undefined) return owned;
      if (repeat || !Object.prototype.hasOwnProperty.call(bindings, code)) return null;
      const action = bindings[code];
      if (!action) return null;
      held.set(code, action);
      if (action === "kick") queue.push({ t: "kick" });
      if (action === "grab") queue.push({ t: "grab" });
      sync();
      return action;
    },
    /** Drop unpublished intent and release only the state already delivered.
     * Idempotent even if invoked repeatedly before another fixed step. */
    releaseAll(): void {
      held.clear();
      queue = [];
      current = delivered;
      sync();
    },
    /** Explicit navigation takes priority; discard only queued physical kicks. */
    clearKick(): void { queue = queue.filter(c => c.t !== "kick"); },
    drain(): Command[] {
      const out = queue;
      queue = [];
      delivered = current;
      return out;
    },
  };
};

export type KeyInput = ReturnType<typeof createKeyInput>;
