// Zod schemas for commands and ScrubbedReport. The vocabulary is in ../crash.ts
// and ../commands.ts; the scrubber is in @webwiz/effects.

import type { Command, CommandLogEntry } from "../commands.js";
import { MAX_LOG_FRAME } from "../commands.js";
import {
  BROWSER_FAMILIES,
  CRASH_SOURCES,
  CRASH_VERSION,
  ERROR_CLASSES,
  EXTENSION_VERSION,
  MAX_BROWSER_MAJOR,
  MAX_REPORT_COMMANDS,
  MAX_REPORT_FRAMES,
  MAX_STACK_LINE,
  OS_FAMILIES,
  SKINS,
  STACK_FILES,
} from "../crash.js";
import { z } from "./zod.js";

export const CommandSchema = z.discriminatedUnion("t", [
  z.strictObject({ t: z.literal("move"), x: z.union([z.literal(-1), z.literal(0), z.literal(1)]) }),
  z.strictObject({ t: z.literal("jump"), down: z.boolean() }),
  z.strictObject({ t: z.literal("crouch"), down: z.boolean() }),
  z.strictObject({ t: z.literal("sprint"), down: z.boolean() }),
  z.strictObject({ t: z.literal("low"), down: z.boolean() }),
  z.strictObject({ t: z.literal("grab") }),
  z.strictObject({ t: z.literal("kick") }),
]);

export const CommandLogEntrySchema = z.strictObject({ f: z.int().min(0).max(MAX_LOG_FRAME), c: CommandSchema });

export const ScrubbedReportSchema = z.strictObject({
  v: z.literal(CRASH_VERSION),
  where: z.enum(CRASH_SOURCES),
  errorClass: z.enum(ERROR_CLASSES),
  /** Our own files only, outermost call last; no function names. */
  frames: z
    .array(z.strictObject({ file: z.enum(STACK_FILES), line: z.int().min(1).max(MAX_STACK_LINE), col: z.int().min(0).max(MAX_STACK_LINE) }))
    .max(MAX_REPORT_FRAMES),
  /** The last commands before the crash. */
  commands: z.array(CommandLogEntrySchema).max(MAX_REPORT_COMMANDS),
  env: z.strictObject({
    ext: z.string().regex(EXTENSION_VERSION),
    browser: z.strictObject({ family: z.enum(BROWSER_FAMILIES), major: z.int().min(0).max(MAX_BROWSER_MAJOR) }),
    os: z.enum(OS_FAMILIES),
    skin: z.enum(SKINS),
    density: z.enum(["A", "B", "C"]),
  }),
});
export type ScrubbedReport = z.infer<typeof ScrubbedReportSchema>;

// The hand-written Command types and the schemas must agree both ways.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const agree: [Same<z.infer<typeof CommandSchema>, Command>, Same<z.infer<typeof CommandLogEntrySchema>, CommandLogEntry>] = [true, true];
void agree;
