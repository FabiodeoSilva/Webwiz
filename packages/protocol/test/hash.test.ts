import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { MAX_HASH53, fmix64, fnv1a64, fnv1a64Bytes, hash53, hash53Bytes, utf8Bytes } from "../src/index.js";

type Vector = { name: string; text: string; utf8: string; fnv1a64: string; fmix64: string; fp: number };
const vectors = (JSON.parse(readFileSync(new URL("./vectors/hash.json", import.meta.url), "utf8")) as { vectors: Vector[] }).vectors;
const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

// Reference FNV-1a 64-bit with BigInt: slow but obviously correct.
const fnv1a64Reference = (bytes: Uint8Array): bigint => {
  let h = 0xcbf29ce484222325n;
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h;
};

describe("utf8Bytes", () => {
  it.each([
    ["", []],
    ["a", [0x61]],
    ["é", [0xc3, 0xa9]],
    ["€", [0xe2, 0x82, 0xac]],
    ["🧙", [0xf0, 0x9f, 0xa7, 0x99]],
  ])("encodes %j", (text, bytes) => {
    expect([...utf8Bytes(text)]).toEqual(bytes);
  });

  it("encodes lone surrogates as U+FFFD, like the WHATWG encoder", () => {
    expect([...utf8Bytes("a\ud800b")]).toEqual([0x61, 0xef, 0xbf, 0xbd, 0x62]);
    expect([...utf8Bytes("\udc00")]).toEqual([0xef, 0xbf, 0xbd]);
  });

  it("matches Node's TextEncoder", () => {
    const enc = new TextEncoder();
    for (const s of ["Toaster", "Ḁ ẞ ǅ", "日本語のテキスト", "mixed 🧙‍♂️ wizards", "a\ud800"]) {
      expect([...utf8Bytes(s)]).toEqual([...enc.encode(s)]);
    }
  });
});

describe("fnv1a64", () => {
  // Published FNV-1a 64-bit test vectors (Landon Curt Noll's FNV test suite).
  it.each([
    ["", 0xcbf29ce484222325n],
    ["a", 0xaf63dc4c8601ec8cn],
    ["foobar", 0x85944171f73967e8n],
  ])("matches the FNV-1a 64 vector for %j", (text, full) => {
    expect(fnv1a64(text)).toBe(full);
  });

  it("matches the BigInt reference on varied text", () => {
    for (const s of ["The toaster is a small electric appliance.", "Ünïcödé — “quotes” and 🧙", "x".repeat(10_000)]) {
      expect(fnv1a64(s)).toBe(fnv1a64Reference(utf8Bytes(s)));
    }
  });
});

describe("fmix64 (MurmurHash3's 64-bit finalizer)", () => {
  it("maps 0 to 0", () => {
    expect(fmix64(0n)).toBe(0n);
  });

  it("stays within 64 bits", () => {
    expect(fmix64((1n << 64n) - 1n) >> 64n).toBe(0n);
  });
});

describe("hash53: the published test vectors (ADR-001, test/vectors/hash.json)", () => {
  it("covers every script the ruling lists", () => {
    expect(vectors.map((v) => v.name)).toEqual(
      expect.arrayContaining(["empty", "ascii", "accented-latin", "greek", "cjk", "arabic", "emoji-outside-bmp", "lone-surrogate"]),
    );
  });

  it.each(vectors.map((v) => [v.name, v] as const))("%s", (_name, v) => {
    expect(hex(utf8Bytes(v.text))).toBe(v.utf8);
    expect(fnv1a64(v.text).toString(16).padStart(16, "0")).toBe(v.fnv1a64);
    expect(fmix64(fnv1a64(v.text)).toString(16).padStart(16, "0")).toBe(v.fmix64);
    expect(hash53(v.text)).toBe(v.fp);
  });
});

describe("hash53: why the finalizer (ADR-001 ruling)", () => {
  // A seeded generator, so the test is deterministic.
  const lcg = (seed: number) => () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;

  it("no longer keeps FNV's weak low bits: bytes differing in one top bit share the low 7 bits only by chance", () => {
    // ADR-001's experiment, on raw bytes (a valid UTF-8 string can't differ in just one top bit).
    const rand = lcg(42);
    const pairs = 2000;
    let truncated = 0;
    let finalized = 0;
    for (let i = 0; i < pairs; i++) {
      const a = Uint8Array.from({ length: 40 }, () => Math.floor(rand() * 256));
      const b = a.slice();
      const at = Math.floor(rand() * 40);
      b[at] = (b[at] ?? 0) ^ 0x80;
      if ((fnv1a64Bytes(a) & 0x7fn) === (fnv1a64Bytes(b) & 0x7fn)) truncated++;
      if ((hash53Bytes(a) & 0x7f) === (hash53Bytes(b) & 0x7f)) finalized++;
    }
    expect(truncated).toBe(pairs); // plain truncation: every pair shares the low 7 bits
    expect(finalized).toBeLessThan(40); // with fmix64: about chance, 2000 / 128 ≈ 16
  });

  it("flips about half the 53 bits when one input bit changes", () => {
    const rand = lcg(7);
    let flipped = 0;
    const trials = 2000;
    for (let i = 0; i < trials; i++) {
      const a = Array.from({ length: 24 }, () => String.fromCharCode(0x61 + Math.floor(rand() * 26))).join("");
      const at = Math.floor(rand() * 24);
      const b = a.slice(0, at) + String.fromCharCode(a.charCodeAt(at) ^ (1 << Math.floor(rand() * 5))) + a.slice(at + 1);
      let x = BigInt(hash53(a)) ^ BigInt(hash53(b));
      while (x) {
        flipped += Number(x & 1n);
        x >>= 1n;
      }
    }
    const mean = flipped / trials;
    expect(mean).toBeGreaterThan(24.5);
    expect(mean).toBeLessThan(28.5);
  });

  it("always returns an integer from 0 to 2^53 - 1", () => {
    for (const s of ["", "a", "zzzzzzzz", "🧙".repeat(50)]) {
      const h = hash53(s);
      expect(Number.isSafeInteger(h)).toBe(true);
      expect(h).toBeGreaterThanOrEqual(0);
      expect(h).toBeLessThanOrEqual(MAX_HASH53);
    }
  });
});
