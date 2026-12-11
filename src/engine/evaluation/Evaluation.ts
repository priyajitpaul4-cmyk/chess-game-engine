import { Position } from '../board/Position';
import {
  BISHOP,
  BISHOP_OFFSETS,
  BLACK,
  KING,
  KNIGHT,
  KNIGHT_OFFSETS,
  PAWN,
  QUEEN,
  ROOK,
  ROOK_OFFSETS,
  WHITE,
  Color,
  colorOf,
  fileOf,
  isOnBoard,
  rankOf,
  typeOf,
} from '../board/types';

/** Material values in centipawns, indexed by piece type. */
export const VALUES = [0, 100, 320, 330, 500, 900, 0] as const;

const PASSED_BONUS = [0, 5, 10, 20, 35, 60, 100, 0];
const DOUBLED_PENALTY = 12;
const ISOLATED_PENALTY = 10;
const BISHOP_PAIR_BONUS = 30;
const ROOK_OPEN_BONUS = 20;
const ROOK_HALF_OPEN_BONUS = 10;
const TEMPO = 10;

/**
 * Piece-square tables are generated instead of typed in, so they cannot
 * drift out of sync and are easy to tune. `rank` is 0..7 from the piece's
 * own back rank; `endgame` blends the king toward the centre.
 */
function pieceSquare(type: number, file: number, rank: number, endgame: boolean): number {
  const centre = 3.5 - Math.max(Math.abs(file - 3.5), Math.abs(rank - 3.5)); // 0 edge .. 3 centre
  switch (type) {
    case PAWN:
      return rank * 4 + (file >= 2 && file <= 5 ? 4 : 0);
    case KNIGHT:
      return Math.round(centre * 12) - 18 + rank * 2;
    case BISHOP:
      return Math.round(centre * 6) - 4;
    case ROOK:
      return (rank === 6 ? 15 : 0) + (file >= 2 && file <= 5 ? 4 : 0);
    case QUEEN:
      return Math.round(centre * 2);
    case KING:
      return endgame
        ? Math.round(centre * 10)
        : (rank === 0 ? 10 : -rank * 10) + (rank === 0 && (file === 2 || file === 6) ? 18 : 0);
    default:
      return 0;
  }
}

const MG_TABLES = [0, PAWN, KNIGHT, BISHOP, ROOK, QUEEN, KING].map((type) =>
  Int16Array.from({ length: 64 }, (_, index) => pieceSquare(type, index & 7, index >> 3, false)),
);
const EG_TABLES = MG_TABLES.map((_, type) =>
  Int16Array.from({ length: 64 }, (_, index) => pieceSquare(type, index & 7, index >> 3, true)),
);

/** Squares a piece can move to (ignoring king safety), used as a mobility term. */
function mobility(board: Int8Array, square: number, type: number, colour: Color): number {
  let count = 0;
  const sliding = type === BISHOP || type === ROOK || type === QUEEN;
  const offsets: readonly number[] = sliding
    ? type === ROOK
      ? ROOK_OFFSETS
      : type === BISHOP
        ? BISHOP_OFFSETS
        : [...BISHOP_OFFSETS, ...ROOK_OFFSETS]
    : KNIGHT_OFFSETS;

  for (const offset of offsets) {
    let to = square + offset;
    while (isOnBoard(to)) {
      const piece = board[to];
      if (!piece) count++;
      else {
        if (colorOf(piece) !== colour) count++;
        break;
      }
      if (!sliding) break;
      to += offset;
    }
  }
  return count;
}

/**
 * Static evaluation in centipawns, from the side to move's point of view.
 *
 * Terms: material, middlegame/endgame piece-square blend, mobility,
 * doubled/isolated/passed pawns, bishop pair, rooks on open files,
 * development and a king pawn-shield, plus a small tempo bonus.
 */
export function evaluate(position: Position): number {
  const board = position.board;
  let mgPhase = 0;
  // Non-pawn material decides how far the position has moved to the endgame.
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const piece = board[sq];
    if (!piece) continue;
    const type = typeOf(piece);
    if (type !== PAWN && type !== KING) mgPhase += VALUES[type];
  }
  const endgameWeight = Math.min(1, Math.max(0, (6400 - mgPhase) / 5200));

  const pawnFiles: number[][][] = Array.from({ length: 2 }, () => Array.from({ length: 8 }, () => [] as number[]));
  const bishops: [number, number] = [0, 0];
  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const piece = board[sq];
    if (!piece) continue;
    if (typeOf(piece) === PAWN) pawnFiles[colorOf(piece)][fileOf(sq)].push(rankOf(sq));
    else if (typeOf(piece) === BISHOP) bishops[colorOf(piece)]++;
  }

  let score = 0; // white perspective
  let mobilityScore = 0;
  let pawnScore = 0;
  let kingScore = 0;

  for (let sq = 0; sq < 128; sq++) {
    if (sq & 0x88) {
      sq += 7;
      continue;
    }
    const piece = board[sq];
    if (!piece) continue;
    const type = typeOf(piece);
    const colour = colorOf(piece);
    const sign = colour === WHITE ? 1 : -1;
    const file = fileOf(sq);
    const relativeRank = colour === WHITE ? rankOf(sq) : 7 - rankOf(sq);
    const tableIndex = relativeRank * 8 + file;
    const pst = MG_TABLES[type][tableIndex] * (1 - endgameWeight) + EG_TABLES[type][tableIndex] * endgameWeight;

    score += sign * (VALUES[type] + pst);

    if (type === KNIGHT || type === BISHOP) {
      mobilityScore += sign * mobility(board, sq, type, colour) * 3;
      if (relativeRank > 0) score += sign * 8; // development
    } else if (type === ROOK) {
      mobilityScore += sign * mobility(board, sq, type, colour) * 2;
      const ownPawns = pawnFiles[colour][file];
      const enemyPawns = pawnFiles[colour === WHITE ? BLACK : WHITE][file];
      if (ownPawns.length === 0) score += sign * (enemyPawns.length === 0 ? ROOK_OPEN_BONUS : ROOK_HALF_OPEN_BONUS);
    } else if (type === QUEEN) {
      mobilityScore += sign * mobility(board, sq, type, colour);
    } else if (type === KING) {
      if (endgameWeight < 0.7) {
        let shield = 0;
        for (const f of [file - 1, file, file + 1]) {
          if (f < 0 || f > 7) continue;
          shield += pawnFiles[colour][f].filter((r) => (colour === WHITE ? r : 7 - r) >= relativeRank + 1 && (colour === WHITE ? r : 7 - r) <= relativeRank + 2).length;
        }
        kingScore += sign * Math.round(shield * 8 * (1 - endgameWeight));
      }
    } else if (type === PAWN) {
      const own = pawnFiles[colour];
      const enemy = pawnFiles[colour === WHITE ? BLACK : WHITE];
      if (own[file].length > 1) pawnScore -= sign * DOUBLED_PENALTY;
      const isolated = (!own[file - 1]?.length && !own[file + 1]?.length);
      if (isolated) pawnScore -= sign * ISOLATED_PENALTY;

      // A pawn is passed when no enemy pawn on its or adjacent files is ahead of it.
      let passed = true;
      for (const f of [file - 1, file, file + 1]) {
        if (f < 0 || f > 7) continue;
        for (const enemyRank of enemy[f]) {
          if (colour === WHITE ? enemyRank > rankOf(sq) : enemyRank < rankOf(sq)) {
            passed = false;
            break;
          }
        }
        if (!passed) break;
      }
      if (passed) pawnScore += sign * PASSED_BONUS[relativeRank];
    }
  }

  score += bishops[WHITE] >= 2 ? BISHOP_PAIR_BONUS : 0;
  score -= bishops[BLACK] >= 2 ? BISHOP_PAIR_BONUS : 0;

  const total = score + mobilityScore + pawnScore + kingScore;
  return (position.turn === WHITE ? total : -total) + TEMPO;
}

/** Same evaluation from White's point of view (useful for the UI). */
export function evaluateWhite(position: Position): number {
  return position.turn === WHITE ? evaluate(position) : -evaluate(position);
}
