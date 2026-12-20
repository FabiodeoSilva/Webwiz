// Test-only exact snapshots. Never hash or round a simulation value to decide equality.
export type Value = undefined | null | boolean | number | string | Value[] | { [key: string]: Value };
export type Frame = { tick: number; commands: Value; state: Value };

export const snapshot = (value: unknown, path = "$"): Value => {
  if (value === null || value === undefined || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`non-finite replay value at ${path}: ${value}`);
    return value;
  }
  if (Array.isArray(value)) return value.map((v, i) => snapshot(v, `${path}[${i}]`));
  if (typeof value !== "object" || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) {
    throw new Error(`non-plain replay value at ${path}; project it explicitly`);
  }
  const record = value as Record<string, unknown>;
  return Object.fromEntries(Object.keys(record).sort().map(k => [k, snapshot(record[k], `${path}.${k}`)]));
};

export type Difference = { path: string; expected: Value; actual: Value; reason?: string };
export const difference = (a: Value, b: Value, path = "$"): Difference | null => {
  if (Object.is(a, b)) return null;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) return { path: `${path}.length`, expected: a.length, actual: b.length };
    for (let i = 0; i < a.length; i++) {
      const d = difference(a[i], b[i], `${path}[${i}]`);
      if (d) return d;
    }
    return null;
  }
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(a) && !Array.isArray(b)) {
    for (const k of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()) {
      const left = Object.hasOwn(a, k), right = Object.hasOwn(b, k);
      if (left !== right) return { path: `${path}.${k}`, expected: a[k], actual: b[k], reason: "key presence differs" };
      const d = difference(a[k], b[k], `${path}.${k}`);
      if (d) return d;
    }
    return null;
  }
  return { path, expected: a, actual: b };
};

export const firstDivergence = (a: readonly Frame[], b: readonly Frame[]) => {
  for (let i = 0; i < Math.min(a.length, b.length); i++) {
    const left = a[i]!, right = b[i]!;
    const d = difference(left, right);
    if (d) return { tick: left.tick, commands: left.commands, ...d };
  }
  if (a.length !== b.length) {
    const firstMissing = (a.length > b.length ? a[b.length] : b[a.length])!;
    return { tick: firstMissing.tick, commands: firstMissing.commands, path: "$.length", expected: a.length, actual: b.length };
  }
  return null;
};

const show = (v: Value) => Object.is(v, -0) ? "-0" : JSON.stringify(v) ?? "undefined";
export const assertReplay = (a: readonly Frame[], b: readonly Frame[], context: string): void => {
  const d = firstDivergence(a, b);
  if (d) throw new Error(`${context}: first divergence at tick ${d.tick}, ${d.path}: expected ${show(d.expected)}, got ${show(d.actual)}; commands=${show(d.commands)}${"reason" in d && d.reason ? `; ${d.reason}` : ""}`);
};
