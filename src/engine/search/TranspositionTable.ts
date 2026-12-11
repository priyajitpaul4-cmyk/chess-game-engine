import { NO_MOVE } from '../board/types';

export const BOUND_EXACT = 1;
export const BOUND_LOWER = 2;
export const BOUND_UPPER = 3;
export type Bound = typeof BOUND_EXACT | typeof BOUND_LOWER | typeof BOUND_UPPER;

export interface TTEntry {
  depth: number;
  score: number;
  move: number;
  bound: Bound;
}

/**
 * Fixed-size transposition table backed by typed arrays.
 *
 * `depth === -1` marks an empty slot. The index comes from the low 32 bits
 * of the Zobrist key; the high 32 bits are stored as a signature so we can
 * detect collisions before trusting an entry.
 */
export class TranspositionTable {
  private readonly mask: number;
  private readonly keyLo: Int32Array;
  private readonly keyHi: Int32Array;
  private readonly depths: Int8Array;
  private readonly scores: Int32Array;
  private readonly moves: Int32Array;
  private readonly bounds: Uint8Array;
  private filled = 0;

  constructor(sizeLog = 18) {
    const size = 1 << sizeLog;
    this.mask = size - 1;
    this.keyLo = new Int32Array(size);
    this.keyHi = new Int32Array(size);
    this.scores = new Int32Array(size);
    this.moves = new Int32Array(size);
    this.bounds = new Uint8Array(size);
    this.depths = new Int8Array(size).fill(-1);
  }

  clear(): void {
    this.depths.fill(-1);
    this.keyHi.fill(0);
    this.filled = 0;
  }

  /** Number of stored entries (approximate under index collisions). */
  get size(): number {
    return this.filled;
  }

  probe(lo: number, hi: number): TTEntry | null {
    const index = lo & this.mask;
    if (this.depths[index] < 0 || this.keyLo[index] !== lo || this.keyHi[index] !== hi) return null;
    return {
      depth: this.depths[index],
      score: this.scores[index],
      move: this.moves[index],
      bound: (this.bounds[index] || BOUND_EXACT) as Bound,
    };
  }

  store(lo: number, hi: number, depth: number, score: number, move: number, bound: Bound): void {
    const index = lo & this.mask;
    const oldDepth = this.depths[index];
    // Deep entries are more valuable; shallow entries never overwrite them.
    if (oldDepth > depth && oldDepth >= 0) return;
    if (oldDepth < 0) this.filled++;
    this.keyLo[index] = lo;
    this.keyHi[index] = hi;
    this.depths[index] = depth;
    this.scores[index] = score;
    this.moves[index] = move;
    this.bounds[index] = bound;
  }

  bestMove(lo: number, hi: number): number {
    return this.probe(lo, hi)?.move ?? NO_MOVE;
  }

  /** Fraction of the table in use, in permille (UCI "hashfull"). */
  hashfull(): number {
    return Math.round((this.filled / (this.mask + 1)) * 1000);
  }
}
