// Block fingerprints (ADR-001, ratified 2026-12-01): FNV-1a 64-bit over the
// text's UTF-8 bytes, then MurmurHash3's 64-bit finalizer (fmix64), keeping the
// low 53 bits so the result fits exactly in a JS number. Permanent once anchors
// are saved. Test vectors: test/vectors/hash.json.
//
// Why the finalizer: in FNV the low bits of the hash depend only on the low bits
// of the input bytes, so plain truncation kept the weakest bits. fmix64 spreads
// every input bit over all 64. It runs once per block, so its cost is negligible.
// Not collision-resistant against a deliberate attacker, which is fine: BlockRef
// also carries occ, sec, ord and quote, and the resolver falls back through
// ADR-001's ladder.

const TWO_32 = 0x1_0000_0000;

/** UTF-8 bytes of a JS string; lone surrogates become U+FFFD, as in the WHATWG encoder. */
export const utf8Bytes = (text: string): Uint8Array => {
  const out: number[] = [];
  for (let i = 0; i < text.length; i++) {
    let cp = text.charCodeAt(i);
    if (cp >= 0xd800 && cp <= 0xdbff) {
      const next = i + 1 < text.length ? text.charCodeAt(i + 1) : 0;
      if (next >= 0xdc00 && next <= 0xdfff) {
        cp = 0x10000 + ((cp - 0xd800) << 10) + (next - 0xdc00);
        i++;
      } else {
        cp = 0xfffd;
      }
    } else if (cp >= 0xdc00 && cp <= 0xdfff) {
      cp = 0xfffd;
    }
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else
      out.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f),
      );
  }
  return Uint8Array.from(out);
};

const MASK64 = (1n << 64n) - 1n;
const MASK53 = (1n << 53n) - 1n;

/** FNV-1a 64-bit of raw bytes. */
export const fnv1a64Bytes = (bytes: Uint8Array): bigint => {
  // 64-bit state as two unsigned 32-bit halves (fast per byte); offset basis 0xcbf29ce484222325.
  let hi = 0xcbf29ce4;
  let lo = 0x84222325;
  for (const byte of bytes) {
    lo = (lo ^ byte) >>> 0;
    // Multiply by the FNV prime 2^40 + 0x1b3, mod 2^64:
    //   h * 0x1b3        → exact in a double (lo * 0x1b3 < 2^41)
    //   h * 2^40         → only lo's low 24 bits reach hi, shifted left by 8
    const loProduct = lo * 0x1b3;
    const carry = Math.floor(loProduct / TWO_32);
    hi = (Math.imul(hi, 0x1b3) + carry + (lo << 8)) >>> 0;
    lo = loProduct % TWO_32;
  }
  return (BigInt(hi) << 32n) | BigInt(lo);
};

/** FNV-1a 64-bit of the UTF-8 bytes of `text`. */
export const fnv1a64 = (text: string): bigint => fnv1a64Bytes(utf8Bytes(text));

/** MurmurHash3's 64-bit finalizer, exactly as ADR-001 spells it (all mod 2^64). */
export const fmix64 = (input: bigint): bigint => {
  let h = input & MASK64;
  h ^= h >> 33n;
  h = (h * 0xff51afd7ed558ccdn) & MASK64;
  h ^= h >> 33n;
  h = (h * 0xc4ceb9fe1a85ec53n) & MASK64;
  h ^= h >> 33n;
  return h;
};

/** The fingerprint of raw bytes: fmix64(FNV-1a 64(bytes)), low 53 bits. */
export const hash53Bytes = (bytes: Uint8Array): number => Number(fmix64(fnv1a64Bytes(bytes)) & MASK53);

/** A block fingerprint: the fingerprint of the UTF-8 bytes of `text`. */
export const hash53 = (text: string): number => hash53Bytes(utf8Bytes(text));
