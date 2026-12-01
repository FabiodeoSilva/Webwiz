// Gate: no WebAssembly and no remotely loaded code in the bundles (extension doc,
// Section 10.1; CLAUDE.md "Stack"). Our own source is also linted for eval.
import { scripts } from "./build-output.ts";

const FORBIDDEN: [RegExp, string][] = [
  [/\bWebAssembly\b/, "WebAssembly (treated as unsupported in content scripts; Appendix A of the ADR doc)"],
  [/\bimportScripts\s*\(/, "importScripts()"],
  [/\bimport\s*\(\s*["'`]https?:/, "import() from a remote URL"],
  [/["'`]https?:\/\/[^"'`]*\.m?js["'`]/, "a remote script URL"],
];

export const checkRemoteCode = (): string[] =>
  scripts().flatMap(([file, code]) =>
    FORBIDDEN.filter(([re]) => re.test(code)).map(([, what]) => `${file} contains ${what}.`),
  );
