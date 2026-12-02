// The crash report's closed vocabulary (extension doc, Section 10.3). Like the
// metric list, a ScrubbedReport has no field that can carry free text: error
// messages, function names, URLs, titles and page text have nowhere to go.
// The Zod schema is in schemas/crash.ts; the guard in guards.ts; the scrubber
// that builds reports in @webwiz/effects.

export const CRASH_VERSION = 1;

/** Built-in error classes and the DOMException names the game can meet; anything else is "Other". */
export const ERROR_CLASSES = [
  "Error",
  "TypeError",
  "RangeError",
  "ReferenceError",
  "SyntaxError",
  "EvalError",
  "URIError",
  "AggregateError",
  "AbortError",
  "DataCloneError",
  "HierarchyRequestError",
  "InvalidCharacterError",
  "InvalidStateError",
  "NetworkError",
  "NotFoundError",
  "NotSupportedError",
  "QuotaExceededError",
  "SecurityError",
  "Other",
] as const;
export type ErrorClass = (typeof ERROR_CLASSES)[number];

/** Where the error happened. */
export const CRASH_SOURCES = ["game", "worker", "relay"] as const;

/** Our bundle files a stack frame may name; split chunks are all "chunk". */
export const STACK_FILES = ["game.js", "background.js", "relay.js", "chunk"] as const;

export const BROWSER_FAMILIES = ["chrome", "edge", "other"] as const;
export const OS_FAMILIES = ["win", "mac", "linux", "cros", "android", "other"] as const;
/** Wikipedia's skins, by their body class without "skin-". */
export const SKINS = ["vector-2022", "vector", "minerva", "monobook", "timeless", "other"] as const;

export const MAX_REPORT_FRAMES = 32;
/** Enough for the last 60 s of input changes (Section 5.6), even at 17 changes a second. */
export const MAX_REPORT_COMMANDS = 1024;
export const MAX_STACK_LINE = 10_000_000;
export const MAX_BROWSER_MAJOR = 9_999;
/** An extension version: one to four dot-separated numbers, as the manifest allows. */
export const EXTENSION_VERSION = /^\d{1,5}(\.\d{1,5}){0,3}$/;
