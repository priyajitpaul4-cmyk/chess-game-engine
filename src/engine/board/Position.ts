import {
  BISHOP,
  BISHOP_OFFSETS,
  BLACK,
  CASTLE_BLACK_KING,
  CASTLE_BLACK_QUEEN,
  CASTLE_CLEAR,
  CASTLE_WHITE_KING,
  CASTLE_WHITE_QUEEN,
  EMPTY,
  FLAG_CAPTURE,
  FLAG_DOUBLE,
  FLAG_EP,
  FLAG_KCASTLE,
  FLAG_PROMOTION,
  FLAG_QCASTLE,
  KING,
  KING_OFFSETS,
  KNIGHT,
  KNIGHT_OFFSETS,
  Move,
  PAWN,
  PROMOTION_TYPES,
  QUEEN,
  ROOK,
  ROOK_OFFSETS,
  START_FEN,
  WHITE,
  Color,
  colorOf,
  fileOf,
  isOnBoard,
  makeMove,
  packMove,
  parseSquare,
  parseUci,
  pieceOf,
  rankOf,
  squareName,
  typeOf,
  unpackMove,
} from './types';
import { Z_CASTLING, Z_EP, Z_PIECE, Z_SIDE } from './zobrist';

const MAX_MOVES = 256;

interface Undo {
  packed: number;
  captured: number;
  capturedSq: number;
  castling: number;
  ep: number;
  halfmove: number;
  hashLo: number;
  hashHi: number;
  kingSq: number;
  rookFrom: number;
  rookTo: number;
  isNull: boolean;
}

/**
 * A complete chess position: 0x88 board, side to move, castling rights,
 * en-passant square, Zobrist key, make/unmake and legal move generation.
 *
 * The UI keeps chess.js as the authority for the *game* (PGN, SAN, draw
 * detection). The engine uses this class for *search*, where speed and
 * full control over make/unmake matter.
 */
export class Position {
  board = new Int8Array(128);
  turn: Color = WHITE;
  castling = 0;
  ep = -1;
  halfmoveClock = 0;
  fullmoveNumber = 1;
  kingSq: [number, number] = [-1, -1];
  hashLo = 0;
  hashHi = 0;
  /** Number of pieces on the board (kings included); makes draw checks cheap. */
  pieceCount = 0;

  private undoStack: Undo[] = [];
  private repLo: number[] = [];
  private repHi: number[] = [];

  constructor(fen: string = START_FEN) {
    this.setFen(fen);
  }

  /* ---------------------------------------------------------------- */
  /* FEN                                                               */
  /* ---------------------------------------------------------------- */

  setFen(fen: string): this {
    const parts = fen.trim().split(/\s+/);
    if (parts.length < 4) throw new Error(`Invalid FEN: ${fen}`);
    const [placement, turnPart, castlePart, epPart, halfPart, fullPart] = parts;

    this.board.fill(EMPTY);
    this.pieceCount = 0;
    this.kingSq = [-1, -1];
    this.undoStack = [];
    this.repLo = [];
    this.repHi = [];

    const ranks = placement.split('/');
    if (ranks.length !== 8) throw new Error(`Invalid FEN board: ${placement}`);
    const pieceFromChar: Record<string, number> = {
      P: pieceOf(WHITE, PAWN), N: pieceOf(WHITE, KNIGHT), B: pieceOf(WHITE, BISHOP),
      R: pieceOf(WHITE, ROOK), Q: pieceOf(WHITE, QUEEN), K: pieceOf(WHITE, KING),
      p: pieceOf(BLACK, PAWN), n: pieceOf(BLACK, KNIGHT), b: pieceOf(BLACK, BISHOP),
      r: pieceOf(BLACK, ROOK), q: pieceOf(BLACK, QUEEN), k: pieceOf(BLACK, KING),
    };
    for (let r = 0; r < 8; r++) {
      let file = 0;
      for (const ch of ranks[r]) {
        if (ch >= '1' && ch <= '8') {
          file += Number(ch);
        } else {
          const piece = pieceFromChar[ch];
          if (!piece || file > 7) throw new Error(`Invalid FEN board: ${placement}`);
          const sq = (7 - r) * 16 + file;
          this.board[sq] = piece;
          this.pieceCount++;
          if (typeOf(piece) === KING) this.kingSq[colorOf(piece)] = sq;
          file++;
        }
      }
      if (file !== 8) throw new Error(`Invalid FEN rank: ${ranks[r]}`);
    }

    if (turnPart !== 'w' && turnPart !== 'b') throw new Error(`Invalid FEN side: ${turnPart}`);
    this.turn = turnPart === 'w' ? WHITE : BLACK;

    this.castling = 0;
    if (castlePart !== '-') {
      for (const ch of castlePart) {
        if (ch === 'K') this.castling |= CASTLE_WHITE_KING;
        else if (ch === 'Q') this.castling |= CASTLE_WHITE_QUEEN;
        else if (ch === 'k') this.castling |= CASTLE_BLACK_KING;
        else if (ch === 'q') this.castling |= CASTLE_BLACK_QUEEN;
        else throw new Error(`Invalid FEN castling: ${castlePart}`);
      }
    }

    this.ep = -1;
    if (epPart !== '-') {
      const sq = parseSquare(epPart);
      if (sq < 0) throw new Error(`Invalid FEN en passant: ${epPart}`);
      this.ep = sq;
    }

    this.halfmoveClock = halfPart ? Number(halfPart) : 0;
    this.fullmoveNumber = fullPart ? Number(fullPart) : 1;
    if (!Number.isFinite(this.halfmoveClock) || !Number.isFinite(this.fullmoveNumber)) {
      throw new Error(`Invalid FEN clocks: ${halfPart} ${fullPart}`);
    }

    if (this.kingSq[WHITE] < 0 || this.kingSq[BLACK] < 0) throw new Error('Invalid FEN: missing king');

    this.computeHash();
    this.repLo.push(this.hashLo);
    this.repHi.push(this.hashHi);
    return this;
  }

  fen(): string {
    let placement = '';
    for (let r = 7; r >= 0; r--) {
      let empty = 0;
      for (let f = 0; f < 8; f++) {
        const piece = this.board[r * 16 + f];
        if (!piece) {
          empty++;
          continue;
        }
        if (empty) {
          placement += empty;
          empty = 0;
        }
        placement += pieceToChar(piece);
      }
      if (empty) placement += empty;
      if (r) placement += '/';
    }
    let castle = '';
    if (this.castling & CASTLE_WHITE_KING) castle += 'K';
    if (this.castling & CASTLE_WHITE_QUEEN) castle += 'Q';
    if (this.castling & CASTLE_BLACK_KING) castle += 'k';
    if (this.castling & CASTLE_BLACK_QUEEN) castle += 'q';
    return [
      placement,
      this.turn === WHITE ? 'w' : 'b',
      castle || '-',
      this.ep >= 0 ? squareName(this.ep) : '-',
      this.halfmoveClock,
      this.fullmoveNumber,
    ].join(' ');
  }

  /* ---------------------------------------------------------------- */
  /* Hashing                                                           */
  /* ---------------------------------------------------------------- */

  private computeHash(): void {
    let lo = 0;
    let hi = 0;
    for (let sq = 0; sq < 128; sq++) {
      const piece = this.board[sq];
      if (!piece) continue;
      lo ^= Z_PIECE[piece].lo[sq];
      hi ^= Z_PIECE[piece].hi[sq];
    }
    if (this.turn === BLACK) {
      lo ^= Z_SIDE.lo[0];
      hi ^= Z_SIDE.hi[0];
    }
    lo ^= Z_CASTLING.lo[this.castling];
    hi ^= Z_CASTLING.hi[this.castling];
    if (this.ep >= 0) {
      lo ^= Z_EP.lo[this.ep];
      hi ^= Z_EP.hi[this.ep];
    }
    this.hashLo = lo | 0;
    this.hashHi = hi | 0;
  }

  /** Recompute the key from scratch; used by tests to validate incrementality. */
  recomputedHash(): { lo: number; hi: number } {
    const lo = this.hashLo;
    const hi = this.hashHi;
    this.computeHash();
    const out = { lo: this.hashLo, hi: this.hashHi };
    this.hashLo = lo;
    this.hashHi = hi;
    return out;
  }

  /** Key used for repetition checks. */
  key(): string {
    return `${this.hashLo},${this.hashHi}`;
  }

  /* ---------------------------------------------------------------- */
  /* Attacks and check                                                 */
  /* ---------------------------------------------------------------- */

  isAttacked(sq: number, by: Color): boolean {
    const b = this.board;
    const pawn = by === WHITE ? pieceOf(WHITE, PAWN) : pieceOf(BLACK, PAWN);
    // White pawns attack "up" (+15/+17), so they sit below the target.
    const pawnFrom = by === WHITE ? [sq - 15, sq - 17] : [sq + 15, sq + 17];
    for (const from of pawnFrom) if (isOnBoard(from) && b[from] === pawn) return true;

    const knight = pieceOf(by, KNIGHT);
    for (const offset of KNIGHT_OFFSETS) {
      const s = sq + offset;
      if (isOnBoard(s) && b[s] === knight) return true;
    }

    const king = pieceOf(by, KING);
    for (const offset of KING_OFFSETS) {
      const s = sq + offset;
      if (isOnBoard(s) && b[s] === king) return true;
    }

    const bishop = pieceOf(by, BISHOP);
    const rook = pieceOf(by, ROOK);
    const queen = pieceOf(by, QUEEN);
    for (const offset of BISHOP_OFFSETS) {
      let s = sq + offset;
      while (isOnBoard(s)) {
        const piece = b[s];
        if (piece) {
          if (piece === bishop || piece === queen) return true;
          break;
        }
        s += offset;
      }
    }
    for (const offset of ROOK_OFFSETS) {
      let s = sq + offset;
      while (isOnBoard(s)) {
        const piece = b[s];
        if (piece) {
          if (piece === rook || piece === queen) return true;
          break;
        }
        s += offset;
      }
    }
    return false;
  }

  isKingAttacked(color: Color): boolean {
    const king = this.kingSq[color];
    return king >= 0 && this.isAttacked(king, (color ^ 1) as Color);
  }

  inCheck(): boolean {
    return this.isKingAttacked(this.turn);
  }

  /* ---------------------------------------------------------------- */
  /* Move generation                                                   */
  /* ---------------------------------------------------------------- */

  /**
   * Pseudo-legal moves packed into `out`. Captures-only mode is used by
   * quiescence search: it keeps captures, en passant and promotions.
   */
  generatePseudo(out: Int32Array, capturesOnly = false): number {
    const us = this.turn;
    const them = (us ^ 1) as Color;
    const b = this.board;
    const push = (from: number, to: number, promo: number, flags: number) => {
      if (count >= out.length) throw new Error('Move buffer overflow');
      out[count++] = (from & 0x7f) | ((to & 0x7f) << 7) | ((promo & 0xf) << 14) | ((flags & 0x3f) << 18);
    };
    let count = 0;

    for (let rank = 0; rank < 8; rank++) {
      for (let file = 0; file < 8; file++) {
        const sq = rank * 16 + file;
        const piece = b[sq];
        if (!piece || colorOf(piece) !== us) continue;
        const type = typeOf(piece);

        if (type === PAWN) {
          const dir = us === WHITE ? 16 : -16;
          const startRank = us === WHITE ? 1 : 6;
          const promoRank = us === WHITE ? 6 : 1;
          const forward = sq + dir;

          const forwardEmpty = isOnBoard(forward) && !b[forward];
          if (forwardEmpty) {
            if (rank === promoRank) {
              for (const promo of PROMOTION_TYPES) push(sq, forward, promo, FLAG_PROMOTION);
            } else if (!capturesOnly) {
              push(sq, forward, 0, 0);
              if (rank === startRank && !b[forward + dir]) push(sq, forward + dir, 0, FLAG_DOUBLE);
            }
          }

          for (const dc of [-1, 1]) {
            const to = sq + dir + dc;
            if (!isOnBoard(to)) continue;
            const target = b[to];
            if (target && colorOf(target) === them) {
              if (rank === promoRank) {
                for (const promo of PROMOTION_TYPES) push(sq, to, promo, FLAG_PROMOTION | FLAG_CAPTURE);
              } else push(sq, to, 0, FLAG_CAPTURE);
            } else if (!target && to === this.ep) {
              push(sq, to, 0, FLAG_EP | FLAG_CAPTURE);
            }
          }
          continue;
        }

        if (type === KNIGHT || type === KING) {
          const offsets = type === KNIGHT ? KNIGHT_OFFSETS : KING_OFFSETS;
          for (const offset of offsets) {
            const to = sq + offset;
            if (!isOnBoard(to)) continue;
            const target = b[to];
            if (target && colorOf(target) === us) continue;
            if (capturesOnly && !target) continue;
            push(sq, to, 0, target ? FLAG_CAPTURE : 0);
          }
          if (type === KING && !capturesOnly) this.generateCastles(push);
          continue;
        }

        const offsets =
          type === BISHOP ? BISHOP_OFFSETS : type === ROOK ? ROOK_OFFSETS : [...BISHOP_OFFSETS, ...ROOK_OFFSETS];
        for (const offset of offsets) {
          let to = sq + offset;
          while (isOnBoard(to)) {
            const target = b[to];
            if (target) {
              if (colorOf(target) === them) push(sq, to, 0, FLAG_CAPTURE);
              break;
            }
            if (!capturesOnly) push(sq, to, 0, 0);
            to += offset;
          }
        }
      }
    }
    return count;
  }

  private generateCastles(push: (from: number, to: number, promo: number, flags: number) => void): void {
    const us = this.turn;
    const them = (us ^ 1) as Color;
    const homeRank = us === WHITE ? 0 : 7;
    const kingSq = homeRank * 16 + 4;
    if (this.kingSq[us] !== kingSq) return;
    if (this.isAttacked(kingSq, them)) return;

    const kingSide = us === WHITE ? CASTLE_WHITE_KING : CASTLE_BLACK_KING;
    const queenSide = us === WHITE ? CASTLE_WHITE_QUEEN : CASTLE_BLACK_QUEEN;
    const rook = pieceOf(us, ROOK);
    const base = homeRank * 16;

    if (this.castling & kingSide) {
      if (
        this.board[base + 7] === rook &&
        !this.board[base + 5] &&
        !this.board[base + 6] &&
        !this.isAttacked(base + 5, them) &&
        !this.isAttacked(base + 6, them)
      ) {
        push(kingSq, base + 6, 0, FLAG_KCASTLE);
      }
    }
    if (this.castling & queenSide) {
      if (
        this.board[base] === rook &&
        !this.board[base + 1] &&
        !this.board[base + 2] &&
        !this.board[base + 3] &&
        !this.isAttacked(base + 3, them) &&
        !this.isAttacked(base + 2, them)
      ) {
        push(kingSq, base + 2, 0, FLAG_QCASTLE);
      }
    }
  }

  /** Pseudo-legal move objects from a square (used by tests and tooling). */
  movesFrom(from: number): Move[] {
    const buffer = new Int32Array(MAX_MOVES);
    const count = this.generatePseudo(buffer);
    const out: Move[] = [];
    for (let i = 0; i < count; i++) if ((buffer[i] & 0x7f) === from) out.push(unpackMove(buffer[i]));
    return out;
  }

  /** All fully legal moves as objects. */
  legalMoves(): Move[] {
    const buffer = new Int32Array(MAX_MOVES);
    const count = this.generatePseudo(buffer);
    const out: Move[] = [];
    for (let i = 0; i < count; i++) {
      if (this.makeLegal(buffer[i])) {
        out.push(unpackMove(buffer[i]));
        this.unmakeMove();
      }
    }
    return out;
  }

  /** True when UCI string is a legal move here. */
  isLegalUci(uci: string): boolean {
    const move = parseUci(uci);
    return !!move && this.legalMoves().some((m) => m.from === move.from && m.to === move.to && m.promo === move.promo);
  }

  hasLegalMove(): boolean {
    const buffer = new Int32Array(MAX_MOVES);
    const count = this.generatePseudo(buffer);
    for (let i = 0; i < count; i++) {
      if (this.makeLegal(buffer[i])) {
        this.unmakeMove();
        return true;
      }
    }
    return false;
  }

  /* ---------------------------------------------------------------- */
  /* Make / unmake                                                     */
  /* ---------------------------------------------------------------- */

  /**
   * Apply a packed move. Moves are pseudo-legal, so callers must verify
   * king safety (use `makeLegal` when in doubt).
   */
  makePacked(packed: number): void {
    const from = packed & 0x7f;
    const to = (packed >> 7) & 0x7f;
    const promo = (packed >> 14) & 0xf;
    const flags = (packed >> 18) & 0x3f;
    const us = this.turn;
    const them = (us ^ 1) as Color;
    const piece = this.board[from];

    const undo: Undo = {
      packed,
      captured: 0,
      capturedSq: -1,
      castling: this.castling,
      ep: this.ep,
      halfmove: this.halfmoveClock,
      hashLo: this.hashLo,
      hashHi: this.hashHi,
      kingSq: this.kingSq[us],
      rookFrom: -1,
      rookTo: -1,
      isNull: false,
    };

    // Remove the old keys.
    if (this.ep >= 0) {
      this.hashLo ^= Z_EP.lo[this.ep];
      this.hashHi ^= Z_EP.hi[this.ep];
    }
    this.hashLo ^= Z_CASTLING.lo[this.castling];
    this.hashHi ^= Z_CASTLING.hi[this.castling];
    this.hashLo ^= Z_PIECE[piece].lo[from];
    this.hashHi ^= Z_PIECE[piece].hi[from];

    this.board[from] = EMPTY;

    if (flags & FLAG_EP) {
      const capturedSq = to + (us === WHITE ? -16 : 16);
      undo.captured = this.board[capturedSq];
      undo.capturedSq = capturedSq;
      this.board[capturedSq] = EMPTY;
      this.pieceCount--;
      this.hashLo ^= Z_PIECE[undo.captured].lo[capturedSq];
      this.hashHi ^= Z_PIECE[undo.captured].hi[capturedSq];
    } else if (this.board[to]) {
      undo.captured = this.board[to];
      undo.capturedSq = to;
      this.pieceCount--;
      this.hashLo ^= Z_PIECE[undo.captured].lo[to];
      this.hashHi ^= Z_PIECE[undo.captured].hi[to];
    }

    const placed = promo ? pieceOf(us, promo) : piece;
    this.board[to] = placed;
    this.hashLo ^= Z_PIECE[placed].lo[to];
    this.hashHi ^= Z_PIECE[placed].hi[to];

    if (flags & FLAG_KCASTLE) {
      undo.rookFrom = to + 1;
      undo.rookTo = to - 1;
      this.board[undo.rookTo] = this.board[undo.rookFrom];
      this.board[undo.rookFrom] = EMPTY;
      this.hashLo ^= Z_PIECE[pieceOf(us, ROOK)].lo[undo.rookFrom] ^ Z_PIECE[pieceOf(us, ROOK)].lo[undo.rookTo];
      this.hashHi ^= Z_PIECE[pieceOf(us, ROOK)].hi[undo.rookFrom] ^ Z_PIECE[pieceOf(us, ROOK)].hi[undo.rookTo];
    } else if (flags & FLAG_QCASTLE) {
      undo.rookFrom = to - 2;
      undo.rookTo = to + 1;
      this.board[undo.rookTo] = this.board[undo.rookFrom];
      this.board[undo.rookFrom] = EMPTY;
      this.hashLo ^= Z_PIECE[pieceOf(us, ROOK)].lo[undo.rookFrom] ^ Z_PIECE[pieceOf(us, ROOK)].lo[undo.rookTo];
      this.hashHi ^= Z_PIECE[pieceOf(us, ROOK)].hi[undo.rookFrom] ^ Z_PIECE[pieceOf(us, ROOK)].hi[undo.rookTo];
    }

    if (typeOf(piece) === KING) this.kingSq[us] = to;

    this.castling &= CASTLE_CLEAR[from] & CASTLE_CLEAR[to];

    this.ep = -1;
    if (flags & FLAG_DOUBLE) {
      // Capturing pawns sit diagonally in front of the pawn that just moved:
      // white e2-e4 -> black pawns on d4/f4 (the skipped square plus 15/17).
      const skipped = (from + to) >> 1;
      const enemyPawn = pieceOf(them, PAWN);
      const captureOffsets = us === WHITE ? [15, 17] : [-15, -17];
      const canCapture = captureOffsets.some(
        (offset) => isOnBoard(skipped + offset) && this.board[skipped + offset] === enemyPawn,
      );
      if (canCapture) this.ep = skipped;
    }

    this.halfmoveClock = flags & (FLAG_CAPTURE | FLAG_EP) || typeOf(piece) === PAWN ? 0 : this.halfmoveClock + 1;
    if (us === BLACK) this.fullmoveNumber++;
    this.turn = them;

    this.hashLo ^= Z_SIDE.lo[0];
    this.hashHi ^= Z_SIDE.hi[0];
    this.hashLo ^= Z_CASTLING.lo[this.castling];
    this.hashHi ^= Z_CASTLING.hi[this.castling];
    if (this.ep >= 0) {
      this.hashLo ^= Z_EP.lo[this.ep];
      this.hashHi ^= Z_EP.hi[this.ep];
    }

    this.undoStack.push(undo);
    this.repLo.push(this.hashLo);
    this.repHi.push(this.hashHi);
  }

  makeMove(move: Move): void {
    this.makePacked(packMove(move));
  }

  unmakeMove(): void {
    const undo = this.undoStack.pop();
    if (!undo) return;
    this.repLo.pop();
    this.repHi.pop();

    if (undo.isNull) {
      this.turn = (this.turn ^ 1) as Color;
      this.ep = undo.ep;
      this.halfmoveClock = undo.halfmove;
      this.castling = undo.castling;
      this.hashLo = undo.hashLo;
      this.hashHi = undo.hashHi;
      return;
    }

    const packed = undo.packed;
    const from = packed & 0x7f;
    const to = (packed >> 7) & 0x7f;
    const promo = (packed >> 14) & 0xf;
    const us = (this.turn ^ 1) as Color;

    this.turn = us;
    if (us === BLACK) this.fullmoveNumber--;

    if (undo.rookFrom >= 0) {
      this.board[undo.rookFrom] = this.board[undo.rookTo];
      this.board[undo.rookTo] = EMPTY;
    }

    this.board[from] = promo ? pieceOf(us, PAWN) : this.board[to];
    this.board[to] = EMPTY;

    if (undo.captured) {
      this.board[undo.capturedSq] = undo.captured;
      this.pieceCount++;
    }

    this.kingSq[us] = undo.kingSq;
    this.castling = undo.castling;
    this.ep = undo.ep;
    this.halfmoveClock = undo.halfmove;
    this.hashLo = undo.hashLo;
    this.hashHi = undo.hashHi;
  }

  /**
   * Make a pseudo-legal move only if it leaves the mover's king safe.
   * Returns false (and restores the position) when the move is illegal.
   */
  makeLegal(packed: number): boolean {
    const us = this.turn;
    this.makePacked(packed);
    if (this.isKingAttacked(us)) {
      this.unmakeMove();
      return false;
    }
    return true;
  }

  makeNullMove(): void {
    const undo: Undo = {
      packed: 0,
      captured: 0,
      capturedSq: -1,
      castling: this.castling,
      ep: this.ep,
      halfmove: this.halfmoveClock,
      hashLo: this.hashLo,
      hashHi: this.hashHi,
      kingSq: -1,
      rookFrom: -1,
      rookTo: -1,
      isNull: true,
    };
    if (this.ep >= 0) {
      this.hashLo ^= Z_EP.lo[this.ep];
      this.hashHi ^= Z_EP.hi[this.ep];
    }
    this.ep = -1;
    this.turn = (this.turn ^ 1) as Color;
    this.hashLo ^= Z_SIDE.lo[0];
    this.hashHi ^= Z_SIDE.hi[0];
    this.halfmoveClock++;
    this.undoStack.push(undo);
    this.repLo.push(this.hashLo);
    this.repHi.push(this.hashHi);
  }

  unmakeNullMove(): void {
    this.unmakeMove();
  }

  /* ---------------------------------------------------------------- */
  /* Game-state helpers used by search                                 */
  /* ---------------------------------------------------------------- */

  isRepetition(): boolean {
    const last = this.repLo.length - 1;
    const stop = Math.max(0, last - this.halfmoveClock);
    for (let i = last - 2; i >= stop; i -= 2) {
      if (this.repLo[i] === this.hashLo && this.repHi[i] === this.hashHi) return true;
    }
    return false;
  }

  isFiftyMoveDraw(): boolean {
    return this.halfmoveClock >= 100;
  }

  /** True when the last make was a null move (used to avoid double null moves). */
  lastMoveWasNull(): boolean {
    return this.undoStack[this.undoStack.length - 1]?.isNull === true;
  }

  /** Publishes the same draw rules chess.js applies, for engine scoring. */
  isInsufficientMaterial(): boolean {
    let minors = 0;
    let bishops = 0;
    const bishopSquareColors = new Set<number>();
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) {
        sq += 7;
        continue;
      }
      const piece = this.board[sq];
      if (!piece) continue;
      const type = typeOf(piece);
      if (type === PAWN || type === ROOK || type === QUEEN) return false;
      if (type === KNIGHT) {
        minors++;
      } else if (type === BISHOP) {
        minors++;
        bishops++;
        bishopSquareColors.add((fileOf(sq) + rankOf(sq)) & 1);
      }
    }
    if (minors <= 1) return true;
    return bishops === minors && bishopSquareColors.size === 1;
  }

  isDraw(): boolean {
    return this.isFiftyMoveDraw() || this.isInsufficientMaterial() || this.isRepetition();
  }

  /** Total non-pawn material for one side, in centipawns (null-move guard). */
  nonPawnMaterial(color: Color): number {
    const values = [0, 0, 320, 330, 500, 900, 0];
    let total = 0;
    for (let sq = 0; sq < 128; sq++) {
      if (sq & 0x88) {
        sq += 7;
        continue;
      }
      const piece = this.board[sq];
      if (piece && colorOf(piece) === color) total += values[typeOf(piece)];
    }
    return total;
  }

  /* ---------------------------------------------------------------- */
  /* Perft                                                             */
  /* ---------------------------------------------------------------- */

  /** Number of legal move sequences of length `depth` from this position. */
  perft(depth: number): number {
    const pool = Array.from({ length: Math.max(1, depth) }, () => new Int32Array(MAX_MOVES));
    return this.perftRec(depth, 0, pool);
  }

  private perftRec(depth: number, ply: number, pool: Int32Array[]): number {
    if (depth === 0) return 1;
    const buffer = pool[ply];
    const count = this.generatePseudo(buffer, false);
    if (depth === 1) {
      let legal = 0;
      for (let i = 0; i < count; i++) {
        if (this.makeLegal(buffer[i])) {
          legal++;
          this.unmakeMove();
        }
      }
      return legal;
    }
    let total = 0;
    for (let i = 0; i < count; i++) {
      if (!this.makeLegal(buffer[i])) continue;
      total += this.perftRec(depth - 1, ply + 1, pool);
      this.unmakeMove();
    }
    return total;
  }
}

function pieceToChar(piece: number): string {
  const chars = ' pnbrqk';
  const ch = chars[typeOf(piece)];
  return colorOf(piece) === WHITE ? ch.toUpperCase() : ch;
}

export { makeMove };
