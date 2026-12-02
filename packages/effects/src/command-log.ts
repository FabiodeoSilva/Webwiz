// The command log (extension doc, Section 5.6): a ring buffer of the latest
// commands with the fixed-step frame each applied on. Cheap from day one; it
// makes crash reports reproducible (Section 10.3) and is the base for replays.
import type { Command, CommandLogEntry } from "@webwiz/protocol";

/** About 60 s of input changes at a busy 17 a second (the crash report's cap). */
export const COMMAND_LOG_CAPACITY = 1024;

export const createCommandLog = (capacity = COMMAND_LOG_CAPACITY) => {
  const ring: CommandLogEntry[] = [];
  let next = 0;
  return {
    push(f: number, c: Command): void {
      const entry = { f, c };
      if (ring.length < capacity) ring.push(entry);
      else ring[next] = entry;
      next = (next + 1) % capacity;
    },
    /** Oldest first. */
    entries(): CommandLogEntry[] {
      return ring.length < capacity ? [...ring] : [...ring.slice(next), ...ring.slice(0, next)];
    },
  };
};
