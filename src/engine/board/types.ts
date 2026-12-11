/**
 * Board core types.
 *
 * Pieces are small integers so that a whole square fits in a byte:
 *   white = 1..6, black = 9..14, empty = 0.
 * The board itself is a 0x88 array (128 entries, only squares with
 * `(index & 0x88) === 0` are real). Off-board detection is a single AND,
 * which keeps the move generator branch-free on the edges.
 */

export const WHITE = 0;
export const BLACK = 1;
export type Color = typeof WHITE | typeof BLACK;

export const EMPTY = 0;

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;
export type PieceType = number;

export const wP = 1;
export const wN = 2;
export const wB = 3;
export const wR = 4;
export const wQ = 5;
export const wK = 6;
export const bP = 9;
export const bN = 10;
export const bB = 11;
export const bR = 12;
export const bQ = 13;
export const bK = 14;

/** 0 for white pieces, 1 for black pieces. */
export const colorOf = (piece: number): Color => (piece >> 3) as Color;
/** Piece type without the colour bit (0 for empty). */
export const typeOf = (piece: number): PieceType => piece & 7;
/** Build a piece code from colour + type. */
export const pieceOf = (color: Color, type: PieceType): number => (color << 3) | type;

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/* ------------------------------------------------------------------ */
/* Squares                                                             */
/* ------------------------------------------------------------------ */

export const SQ_A1 = 0x00;
export const SQ_B1 = 0x01;
export const SQ_C1 = 0x02;
export const SQ_D1 = 0x03;
export const SQ_E1 = 0x04;
export const SQ_F1 = 0x05;
export const SQ_G1 = 0x06;
export const SQ_H1 = 0x07;
export const SQ_A8 = 0x70;
export const SQ_H8 = 0x77;

export const isOnBoard = (sq: number): boolean => sq >= 0 && sq < 128 && (sq & 0x88) === 0;
export const fileOf = (sq: number): number => sq & 7;
export const rankOf = (sq: number): number => sq >> 4;

const FILE_CHARS = 'abcdefgh';
/** 0x88 square -> "e4". */
export function squareName(sq: number): string {
  return FILE_CHARS[fileOf(sq)] + (rankOf(sq) + 1);
}
/** "e4" -> 0x88 square, or -1 when the string is not a square. */
export function parseSquare(name: string): number {
  if (name.length !== 2) return -1;
  const file = FILE_CHARS.indexOf(name[0].toLowerCase());
  const rank = '12345678'.indexOf(name[1]);
  if (file < 0 || rank < 0) return -1;
  return rank * 16 + file;
}

/* ------------------------------------------------------------------ */
/* Moves                                                               */
/* ------------------------------------------------------------------ */

export const FLAG_NORMAL = 0;
export const FLAG_CAPTURE = 1;
export const FLAG_EP = 2;
export const FLAG_KCASTLE = 4;
export const FLAG_QCASTLE = 8;
export const FLAG_DOUBLE = 16;
export const FLAG_PROMOTION = 32;

export interface Move {
  from: number;
  to: number;
  /** Promotion piece *type* (KNIGHT/BISHOP/ROOK/QUEEN), or 0. */
  promo: number;
  flags: number;
}

export const PROMO_LETTERS: Record<number, string> = { 2: 'n', 3: 'b', 4: 'r', 5: 'q' };

export function makeMove(from: number, to: number, promo = 0, flags = FLAG_NORMAL): Move {
  return { from, to, promo, flags };
}

/** UCI long algebraic notation, e.g. "e2e4" or "e7e8q". */
export function moveToUci(m: Move): string {
  return squareName(m.from) + squareName(m.to) + (m.promo ? PROMO_LETTERS[m.promo] : '');
}

/** "e2e4q" / "e2e4" -> Move (promotion defaults to queen). */
export function parseUci(uci: string): Move | null {
  if (uci.length < 4 || uci.length > 5) return null;
  const from = parseSquare(uci.slice(0, 2));
  const to = parseSquare(uci.slice(2, 4));
  if (from < 0 || to < 0) return null;
  const promo = uci.length === 5 ? 'nbrq'.indexOf(uci[4].toLowerCase()) + 2 : 0;
  if (uci.length === 5 && promo < 2) return null;
  return makeMove(from, to, promo);
}

/* ------------------------------------------------------------------ */
/* Squares, offsets and castling rights                                */
/* ------------------------------------------------------------------ */

export const KNIGHT_OFFSETS = [-33, -31, -18, -14, 14, 18, 31, 33] as const;
export const BISHOP_OFFSETS = [-17, -15, 15, 17] as const;
export const ROOK_OFFSETS = [-16, -1, 1, 16] as const;
export const KING_OFFSETS = [-17, -16, -15, -1, 1, 15, 16, 17] as const;
export const PROMOTION_TYPES = [QUEEN, ROOK, BISHOP, KNIGHT] as const;

export const CASTLE_WHITE_KING = 1;
export const CASTLE_WHITE_QUEEN = 2;
export const CASTLE_BLACK_KING = 4;
export const CASTLE_BLACK_QUEEN = 8;
export const CASTLE_ALL = 15;

/** Right to clear for a piece leaving or being captured on a square. */
export const CASTLE_CLEAR: Int8Array = (() => {
  const t = new Int8Array(128).fill(CASTLE_ALL);
  t[SQ_E1] = CASTLE_ALL & ~(CASTLE_WHITE_KING | CASTLE_WHITE_QUEEN);
  t[SQ_H1] = CASTLE_ALL & ~CASTLE_WHITE_KING;
  t[SQ_A1] = CASTLE_ALL & ~CASTLE_WHITE_QUEEN;
  t[SQ_E1 + 0x70] = CASTLE_ALL & ~(CASTLE_BLACK_KING | CASTLE_BLACK_QUEEN);
  t[SQ_H1 + 0x70] = CASTLE_ALL & ~CASTLE_BLACK_KING;
  t[SQ_A1 + 0x70] = CASTLE_ALL & ~CASTLE_BLACK_QUEEN;
  return t;
})();

/* ------------------------------------------------------------------ */
/* Move packing (used by the transposition table, killers, PV table)   */
/* ------------------------------------------------------------------ */

/** Pack a move into a 32-bit integer: from (7b) | to (7b) | promo (4b) | flags (6b). */
export function packMove(m: Move): number {
  return (m.from & 0x7f) | ((m.to & 0x7f) << 7) | ((m.promo & 0xf) << 14) | ((m.flags & 0x3f) << 18);
}

export function unpackMove(packed: number): Move {
  return {
    from: packed & 0x7f,
    to: (packed >> 7) & 0x7f,
    promo: (packed >> 14) & 0xf,
    flags: (packed >> 18) & 0x3f,
  };
}

export const NO_MOVE = 0;

export function packedToUci(packed: number): string {
  return packed === NO_MOVE ? '(none)' : moveToUci(unpackMove(packed));
}
