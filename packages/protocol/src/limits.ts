// Limits set by ADR-001 ("On the network"): live updates carry 16-bit block IDs
// and 16-bit character positions, so the protocol rejects anything above them.

/** Largest 53-bit hash: block fingerprints fit exactly in a JS number (ADR-001). */
export const MAX_HASH53 = Number.MAX_SAFE_INTEGER; // 2^53 - 1

/** At most 65,535 blocks per article. */
export const MAX_BLOCKS_PER_ARTICLE = 0xffff;

/** At most 65,535 UTF-16 code units per block. */
export const MAX_BLOCK_UTF16_UNITS = 0xffff;

/** A BlockRef's quote: the first ~24 normalized characters, measured in UTF-16 code units. */
export const QUOTE_MAX_UTF16_UNITS = 24;
