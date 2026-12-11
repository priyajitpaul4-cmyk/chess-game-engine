/**
 * Zobrist hashing.
 *
 * Every position feature (piece on square, side to move, castling rights,
 * en-passant file) is XORed into a 64-bit key stored as two 32-bit halves.
 * The generator is a deterministic xorshift32 so keys are stable across runs
 * (important for reproducible tests and warm transposition tables).
 */

const PIECE_CODES = 16;
const SQUARES = 128;

function xorshift32(seed: number) {
  let x = seed | 0;
  return () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return x | 0;
  };
}

function keys(count: number, seed: number): { lo: Int32Array; hi: Int32Array } {
  const rand = xorshift32(seed);
  const lo = new Int32Array(count);
  const hi = new Int32Array(count);
  for (let i = 0; i < count; i++) {
    lo[i] = rand();
    hi[i] = rand();
  }
  return { lo, hi };
}

export const Z_PIECE = Array.from({ length: PIECE_CODES }, (_, p) => keys(SQUARES, 0x9e3779b9 ^ (p * 0x85ebca6b)));
export const Z_SIDE = keys(1, 0xc2b2ae35);
export const Z_CASTLING = keys(16, 0x27d4eb2f);
export const Z_EP = keys(SQUARES, 0x165667b1);

/** Mix a 64-bit key into a well-distributed 32-bit signature (FNV-style). */
export function signature(lo: number, hi: number): number {
  let h = (lo ^ 0x9e3779b9) | 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= hi;
  h = Math.imul(h ^ (h >>> 16), 0x27d4eb2f);
  return h | 0;
}
