import { describe, expect, it } from "vitest";
import { MAX_HASH53, hash53, utf8Bytes } from "../src/index.js";

// Reference FNV-1a 64-bit with BigInt: slow but obviously correct.
const fnv1a64Reference = (bytes: Uint8Array): bigint => {
  let h = 0xcbf29ce484222325n;
  for (const b of bytes) {
    h ^= BigInt(b);
    h = (h * 0x100000001b3n) & 0xffffffffffffffffn;
  }
  return h;
};
const low53 = (h: bigint): number => Number(h & ((1n << 53n) - 1n));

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

describe("hash53: FNV-1a 64-bit over UTF-8, low 53 bits", () => {
  // Published FNV-1a 64-bit test vectors (Landon Curt Noll's FNV test suite).
  it.each([
    ["", 0xcbf29ce484222325n],
    ["a", 0xaf63dc4c8601ec8cn],
    ["foobar", 0x85944171f73967e8n],
  ])("matches the FNV-1a 64 vector for %j", (text, full) => {
    expect(hash53(text)).toBe(low53(full));
  });

  it("matches the BigInt reference on varied text", () => {
    const samples = [
      "The toaster is a small electric appliance.",
      "History > Early life",
      "Ünïcödé — “quotes” and 🧙 wizards",
      "x".repeat(10_000),
    ];
    for (const s of samples) {
      expect(hash53(s)).toBe(low53(fnv1a64Reference(utf8Bytes(s))));
    }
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
