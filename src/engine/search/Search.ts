import { Position } from '../board/Position';
import { FLAG_CAPTURE, FLAG_EP, FLAG_PROMOTION, NO_MOVE, moveToUci, typeOf, unpackMove } from '../board/types';
import { evaluate, VALUES } from '../evaluation/Evaluation';
import { BOUND_EXACT, BOUND_LOWER, BOUND_UPPER, Bound, TranspositionTable } from './TranspositionTable';

/** Mate scores are "MATE - ply" so a faster mate always scores higher. */
export const MATE = 100000;
export const MATE_THRESHOLD = MATE - 200;
export const MAX_PLY = 64;
const INF = 1_000_000;
const MAX_MOVES = 256;

export interface SearchLimits {
  /** Maximum iterative-deepening depth. */
  depth: number;
  /** Hard time limit in milliseconds. */
  timeMs: number;
}

export interface SearchInfo {
  depth: number;
  seldepth: number;
  /** Centipawns from the side to move; mate scores are |score| > 99000. */
  score: number;
  nodes: number;
  timeMs: number;
  nps: number;
  /** Principal variation in UCI notation. */
  pv: string[];
  hashfull: number;
}

export interface SearchResult extends SearchInfo {
  /** UCI move, or null when the position is terminal. */
  bestMove: string | null;
}

export interface SearcherOptions {
  /** Null-move pruning; off makes the search a plain alpha-beta reference. */
  nullMove?: boolean;
  /** Late-move reductions; off makes alpha-beta visit the full-width tree. */
  lateMoveReductions?: boolean;
  /** Log2 of the transposition-table slot count. */
  ttSizeLog?: number;
}

/**
 * Negamax + alpha-beta searcher.
 *
 * Features: iterative deepening, principal-variation search, transposition
 * table with mate-distance correction, MVV-LVA / killer / history move
 * ordering, check extension, null-move pruning, late-move reductions and
 * quiescence search with stand-pat.
 */
export class Searcher {
  readonly tt: TranspositionTable;
  readonly options: Required<SearcherOptions>;
  nodes = 0;
  seldepth = 0;

  private stopped = false;
  private deadline = Infinity;
  private startTime = 0;
  private killers = new Int32Array(MAX_PLY * 2);
  private history = new Int32Array(16 * 128);
  private pvTable = new Int32Array(MAX_PLY * MAX_PLY);
  private pvLength = new Int32Array(MAX_PLY + 1);
  private moveBuffers: Int32Array[] = [];
  private scoreBuffers: Int32Array[] = [];
  private position = new Position();

  constructor(options: SearcherOptions = {}) {
    this.options = {
      nullMove: options.nullMove ?? true,
      lateMoveReductions: options.lateMoveReductions ?? true,
      ttSizeLog: options.ttSizeLog ?? 18,
    };
    this.tt = new TranspositionTable(this.options.ttSizeLog);
    for (let ply = 0; ply < MAX_PLY; ply++) {
      this.moveBuffers.push(new Int32Array(MAX_MOVES));
      this.scoreBuffers.push(new Int32Array(MAX_MOVES));
    }
  }

  /** Forget the table and heuristics (new game / different position family). */
  clear(): void {
    this.tt.clear();
    this.killers.fill(0);
    this.history.fill(0);
  }

  /** Ask a running search to stop at the next node check. */
  requestStop(): void {
    this.stopped = true;
  }

  /* ---------------------------------------------------------------- */
  /* Public search entry points                                        */
  /* ---------------------------------------------------------------- */

  /**
   * Iterative-deepening search. Yields to the event loop between depths so
   * a Web Worker can keep processing `stop`/`isready` while thinking.
   */
  async search(
    positionOrFen: Position | string,
    limits: SearchLimits,
    onInfo?: (info: SearchInfo) => void,
  ): Promise<SearchResult> {
    const position = typeof positionOrFen === 'string' ? new Position(positionOrFen) : positionOrFen;
    this.start(position, limits);

    const alreadyDrawn =
      position.isFiftyMoveDraw() || position.isInsufficientMaterial() || position.isRepetition();
    if (alreadyDrawn) return this.buildResult(0, 0, [], null);

    const maxDepth = Math.min(MAX_PLY - 4, Math.max(1, Math.floor(limits.depth) || 4));
    let result: SearchResult | null = null;

    for (let depth = 1; depth <= maxDepth; depth++) {
      this.pvLength[0] = 0;
      const score = this.negamax(position, depth, -INF, INF, 0);
      if (this.stopped) break;

      const pv = this.extractPv();
      result = this.buildResult(depth, score, pv, pv.length ? moveToUci(unpackMove(pv[0])) : null);
      onInfo?.(result);

      if (Math.abs(score) > MATE_THRESHOLD) break; // mate found, deeper search is pointless
      const elapsed = Date.now() - this.startTime;
      if (elapsed > limits.timeMs * 0.55) break; // next iteration would not finish
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    if (!result) {
      const legal = position.legalMoves();
      result = this.buildResult(0, position.inCheck() && legal.length === 0 ? -MATE : 0, [], legal.length ? moveToUci(legal[0]) : null);
    }
    return result;
  }

  /** Same as `search` but synchronous, for tests and node-count checks. */
  searchSync(positionOrFen: Position | string, limits: SearchLimits, onInfo?: (info: SearchInfo) => void): SearchResult {
    const position = typeof positionOrFen === 'string' ? new Position(positionOrFen) : positionOrFen;
    this.start(position, limits);
    if (position.isFiftyMoveDraw() || position.isInsufficientMaterial() || position.isRepetition()) {
      return this.buildResult(0, 0, [], null);
    }
    const maxDepth = Math.min(MAX_PLY - 4, Math.max(1, Math.floor(limits.depth) || 4));
    let result: SearchResult | null = null;

    for (let depth = 1; depth <= maxDepth; depth++) {
      this.pvLength[0] = 0;
      const score = this.negamax(position, depth, -INF, INF, 0);
      if (this.stopped) break;
      const pv = this.extractPv();
      result = this.buildResult(depth, score, pv, pv.length ? moveToUci(unpackMove(pv[0])) : null);
      onInfo?.(result);
      if (Math.abs(score) > MATE_THRESHOLD) break;
      if (Date.now() - this.startTime > limits.timeMs * 0.55) break;
    }
    if (!result) {
      const legal = position.legalMoves();
      result = this.buildResult(0, position.inCheck() && legal.length === 0 ? -MATE : 0, [], legal.length ? moveToUci(legal[0]) : null);
    }
    return result;
  }

  private start(position: Position, limits: SearchLimits): void {
    this.position = position;
    this.nodes = 0;
    this.seldepth = 0;
    this.stopped = false;
    this.startTime = Date.now();
    this.deadline = this.startTime + Math.max(20, limits.timeMs || 1000);
    this.killers.fill(0);
    this.history.fill(0);
  }

  private buildResult(depth: number, score: number, pv: number[], bestMove: string | null): SearchResult {
    const timeMs = Math.max(1, Date.now() - this.startTime);
    return {
      depth,
      seldepth: this.seldepth,
      score,
      nodes: this.nodes,
      timeMs,
      nps: Math.round((this.nodes / timeMs) * 1000),
      pv: pv.map((packed) => moveToUci(unpackMove(packed))),
      hashfull: this.tt.hashfull(),
      bestMove,
    };
  }

  private extractPv(): number[] {
    return Array.from(this.pvTable.slice(0, this.pvLength[0]));
  }

  /* ---------------------------------------------------------------- */
  /* Core search                                                       */
  /* ---------------------------------------------------------------- */

  private checkTime(): boolean {
    if ((this.nodes & 1023) === 0 && Date.now() >= this.deadline) this.stopped = true;
    return this.stopped;
  }

  /** Negamax with alpha-beta. `ply` is the distance from the root. */
  negamax(position: Position, depth: number, alpha: number, beta: number, ply: number): number {
    this.nodes++;
    if (this.checkTime()) return 0;
    this.pvLength[ply] = ply;
    this.seldepth = Math.max(this.seldepth, ply);
    if (ply >= MAX_PLY - 2) return evaluate(position);

    if (ply > 0 && (position.isRepetition() || position.isFiftyMoveDraw())) return 0;
    if (ply > 0 && position.pieceCount <= 6 && position.isInsufficientMaterial()) return 0;

    const inCheck = position.inCheck();
    if (inCheck) depth++; // check extension
    if (depth <= 0) return this.quiescence(position, alpha, beta, ply);

    const alphaOriginal = alpha;
    let ttMove = NO_MOVE;
    if (ply > 0) {
      const entry = this.tt.probe(position.hashLo, position.hashHi);
      if (entry) {
        ttMove = entry.move;
        if (entry.depth >= depth) {
          let score = entry.score;
          if (score > MATE_THRESHOLD) score -= ply;
          else if (score < -MATE_THRESHOLD) score += ply;
          if (entry.bound === BOUND_EXACT) return score;
          if (entry.bound === BOUND_LOWER && score > alpha) alpha = score;
          else if (entry.bound === BOUND_UPPER && score < beta) beta = score;
          if (alpha >= beta) return score;
        }
      }
    }

    // Null-move pruning: give the opponent a free move; if we are still too
    // good, the real move almost certainly fails high. Skipped in check,
    // in pawn endgames (zugzwang) and when a null move was just played.
    if (
      this.options.nullMove &&
      !inCheck &&
      depth >= 3 &&
      ply > 0 &&
      beta < MATE_THRESHOLD &&
      !position.lastMoveWasNull() &&
      position.nonPawnMaterial(position.turn) > 0
    ) {
      position.makeNullMove();
      const score = -this.negamax(position, depth - 3, -beta, -beta + 1, ply + 1);
      position.unmakeNullMove();
      if (this.stopped) return 0;
      if (score >= beta) return score > MATE_THRESHOLD ? beta : score;
    }

    const buffer = this.moveBuffers[ply];
    const scores = this.scoreBuffers[ply];
    const count = position.generatePseudo(buffer, false);
    this.orderMoves(position, buffer, scores, count, ttMove, ply);

    const killer1 = this.killers[ply * 2];
    const killer2 = this.killers[ply * 2 + 1];
    let bestScore = -INF;
    let bestMove = NO_MOVE;
    let legal = 0;

    for (let i = 0; i < count; i++) {
      const move = buffer[i];
      const movingPiece = position.board[move & 0x7f];
      const flags = (move >> 18) & 0x3f;
      const to = (move >> 7) & 0x7f;
      const quiet = !(flags & (FLAG_CAPTURE | FLAG_PROMOTION)) && !position.board[to];

      if (!position.makeLegal(move)) continue;
      legal++;

      const givesCheck = position.inCheck();
      let score: number;

      if (legal === 1) {
        score = -this.negamax(position, depth - 1, -beta, -alpha, ply + 1);
      } else {
        let reduction = 0;
        if (
          this.options.lateMoveReductions &&
          quiet &&
          !givesCheck &&
          !inCheck &&
          depth >= 3 &&
          legal > 4 &&
          move !== ttMove &&
          move !== killer1 &&
          move !== killer2
        ) {
          reduction = legal > 10 ? 2 : 1;
          reduction = Math.min(reduction, depth - 2);
        }
        score = -this.negamax(position, depth - 1 - reduction, -alpha - 1, -alpha, ply + 1);
        if (!this.stopped && reduction > 0 && score > alpha) {
          score = -this.negamax(position, depth - 1, -alpha - 1, -alpha, ply + 1);
        }
        if (!this.stopped && score > alpha && score < beta) {
          score = -this.negamax(position, depth - 1, -beta, -alpha, ply + 1);
        }
      }

      position.unmakeMove();
      if (this.stopped) return 0;

      if (score > bestScore) {
        bestScore = score;
        bestMove = move;
      }

      if (score > alpha) {
        alpha = score;
        this.pvTable[ply * MAX_PLY + ply] = move;
        let child = ply + 1;
        while (child < this.pvLength[ply + 1]) {
          this.pvTable[ply * MAX_PLY + child] = this.pvTable[(ply + 1) * MAX_PLY + child];
          child++;
        }
        this.pvLength[ply] = this.pvLength[ply + 1];

        if (score >= beta) {
          if (quiet) {
            if (this.killers[ply * 2] !== move) {
              this.killers[ply * 2 + 1] = this.killers[ply * 2];
              this.killers[ply * 2] = move;
            }
            const pieceIndex = typeOf(movingPiece);
            this.history[pieceIndex * 128 + to] = Math.min(
              1_000_000,
              this.history[pieceIndex * 128 + to] + depth * depth,
            );
          }
          break;
        }
      }
    }

    if (legal === 0) return inCheck ? -MATE + ply : 0;

    const bound: Bound = bestScore <= alphaOriginal ? BOUND_UPPER : bestScore >= beta ? BOUND_LOWER : BOUND_EXACT;
    const storedScore =
      bestScore > MATE_THRESHOLD ? bestScore + ply : bestScore < -MATE_THRESHOLD ? bestScore - ply : bestScore;
    this.tt.store(position.hashLo, position.hashHi, depth, storedScore, bestMove, bound);
    return bestScore;
  }

  /**
   * Quiescence: only captures, en-passant and promotions at depth 0, with a
   * stand-pat option so the side to move is never forced into a bad trade.
   * When in check every evasion is searched instead of standing pat.
   */
  private quiescence(position: Position, alpha: number, beta: number, ply: number): number {
    this.nodes++;
    if (this.checkTime()) return 0;
    this.pvLength[ply] = ply;
    this.seldepth = Math.max(this.seldepth, ply);
    if (ply >= MAX_PLY - 2) return evaluate(position);

    const inCheck = position.inCheck();
    let bestScore = inCheck ? -INF : evaluate(position);
    if (!inCheck) {
      if (bestScore >= beta) return bestScore;
      if (bestScore > alpha) alpha = bestScore;
    }

    const buffer = this.moveBuffers[ply];
    const scores = this.scoreBuffers[ply];
    const count = position.generatePseudo(buffer, !inCheck);
    this.orderMoves(position, buffer, scores, count, NO_MOVE, ply);

    let legal = 0;
    for (let i = 0; i < count; i++) {
      const move = buffer[i];
      if (!position.makeLegal(move)) continue;
      legal++;
      const score = -this.quiescence(position, -beta, -alpha, ply + 1);
      position.unmakeMove();
      if (this.stopped) return 0;
      if (score > bestScore) bestScore = score;
      if (score > alpha) alpha = score;
      if (alpha >= beta) break;
    }

    if (inCheck && legal === 0) return -MATE + ply;
    return bestScore;
  }

  /* ---------------------------------------------------------------- */
  /* Move ordering                                                     */
  /* ---------------------------------------------------------------- */

  private orderMoves(
    position: Position,
    moves: Int32Array,
    scores: Int32Array,
    count: number,
    ttMove: number,
    ply: number,
  ): void {
    const killer1 = this.killers[ply * 2];
    const killer2 = this.killers[ply * 2 + 1];

    for (let i = 0; i < count; i++) {
      const move = moves[i];
      const from = move & 0x7f;
      const to = (move >> 7) & 0x7f;
      const flags = (move >> 18) & 0x3f;
      const movingPiece = position.board[from];

      let score: number;
      if (move === ttMove) {
        score = 100_000_000;
      } else if (flags & FLAG_EP) {
        score = 5_000_000 + VALUES[1] * 16;
      } else {
        const victim = position.board[to];
        if (victim) {
          // MVV-LVA: most valuable victim first, least valuable attacker first.
          score = 5_000_000 + VALUES[typeOf(victim)] * 16 - VALUES[typeOf(movingPiece)];
        } else if (flags & FLAG_PROMOTION) {
          score = 4_000_000 + VALUES[(move >> 14) & 0xf];
        } else if (move === killer1) {
          score = 3_000_000;
        } else if (move === killer2) {
          score = 2_000_000;
        } else {
          score = this.history[typeOf(movingPiece) * 128 + to];
        }
      }
      scores[i] = score;
    }

    // Insertion sort: move lists are short and nearly ordered after the
    // first iteration, which makes this cheaper than a comparator sort.
    for (let i = 1; i < count; i++) {
      const move = moves[i];
      const score = scores[i];
      let j = i - 1;
      while (j >= 0 && scores[j] < score) {
        moves[j + 1] = moves[j];
        scores[j + 1] = scores[j];
        j--;
      }
      moves[j + 1] = move;
      scores[j + 1] = score;
    }
  }
}
