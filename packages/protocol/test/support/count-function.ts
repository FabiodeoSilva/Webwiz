// T23 (docs/plans/H1.md, R2-09): the worker validates every message with Zod, and
// Zod must never generate code there (CLAUDE.md rule 7). Before any test file loads
// a schema, `globalThis.Function` is replaced by a counter that still works; after
// the file, every schema having parsed its valid and invalid samples (guards.test's
// mutants, messages.test's rejections, ...), the count must be zero.
import { afterAll, beforeAll } from "vitest";

const real = globalThis.Function;
let calls = 0;
const counting: FunctionConstructor = new Proxy(real, {
  apply(target, self, args: string[]) {
    calls++;
    return Reflect.apply(target, self, args);
  },
  construct(target, args: string[], newTarget: unknown): object {
    calls++;
    return Reflect.construct(target, args, (newTarget === counting ? target : newTarget) as FunctionConstructor) as object;
  },
});
globalThis.Function = counting;

/** How many times the Function constructor ran since this file started (or since the last reset). */
export const functionCalls = (): number => calls;
export const resetFunctionCalls = (): void => {
  calls = 0;
};
export const isCounting = (): boolean => globalThis.Function === counting;

beforeAll(() => {
  calls = 0;
});
afterAll(() => {
  if (calls !== 0) throw new Error(`T23: the Function constructor ran ${calls} times in this file; Zod must stay jitless`);
});
