// The telemetry endpoint ships empty (M1 PR I; ADR-021, decision 7): production
// sends nothing until the tester package sets it, after the privacy policy
// (ADR-014). apps/extension/lib/sw/endpoint.ts writes the value after a marker in
// one string literal; the built worker must carry it, and every copy must be empty.
import { scripts } from "./build-output.ts";

const MARK = "ww-endpoint:";

export const endpointProblems = (files: readonly [string, string][]): string[] => {
  const found = files.flatMap(([file, code]) => [...code.matchAll(/(["'`])ww-endpoint:([^"'`]*)\1/g)].map((m) => [file, m[2] ?? ""] as const));
  if (found.length === 0) return [`no "${MARK}" marker in the build: the endpoint can't be checked`];
  return found.filter(([, value]) => value !== "").map(([file, value]) => `${file} sends telemetry to "${value}": production ships the endpoint empty`);
};

export const checkEndpoint = (): string[] => endpointProblems(scripts());
