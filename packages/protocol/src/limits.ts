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
/** A saved anchor's context: about 16 characters on each side of the spot, in UTF-16 code units (M1 PR G). */
export const CONTEXT_UTF16_UNITS = 16;

/**
 * Air offsets stay strictly inside ±64 em, half the wire's ±128: the sender picks
 * the nearest block as the air reference and switches before reaching this
 * (ADR-001 ruling, 2026-12-01). The re-anchoring itself needs the live layout; its
 * first producer is the ghost-run recorder (spike S12).
 */
export const AIR_REANCHOR_LIMIT_EM = 64;

/** The simulation clamps velocity to ±511 em/s, so it always fits the wire's ±512 (ADR-001 ruling). */
export const SPEED_CAP_EM_S = 511;
