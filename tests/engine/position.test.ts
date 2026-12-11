import { describe, expect, it } from 'vitest';
import { Chess } from 'chess.js';
import { Position } from '../../src/engine/board/Position';
import { START_FEN, moveToUci, parseUci, squareName } from '../../src/engine/board/types';

describe('board representation', () => {
  it('parses and prints FEN', () => {
    for (const fen of [
      START_FEN,
      'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
      '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - - 0 1',
      '4k3/8/8/8/8/8/8/4K2R b K - 12 34',
    ]) {
      expect(new Position(fen).fen()).toBe(fen);
    }
  });

  it('rejects malformed FEN', () => {
    for (const fen of ['', 'garbage', '8/8/8/8/8/8/8/8 w - - 0 1', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR x KQkq - 0 1']) {
      expect(() => new Position(fen)).toThrow();
    }
  });

  it('agrees with chess.js on legal moves in tricky positions', () => {
    const fens = [
      START_FEN,
      'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
      '4k3/8/8/3pP3/8/8/8/4K3 w - d6 0 1',
      'r3k2r/8/8/8/8/8/8/R3K2R b KQkq - 0 1',
      '4k3/P7/8/8/8/8/8/4K3 w - - 0 1',
    ];
    for (const fen of fens) {
      const ours = new Position(fen)
        .legalMoves()
        .map(moveToUci)
        .sort();
      const theirs = new Chess(fen)
        .moves({ verbose: true })
        .map((m) => m.from + m.to + (m.promotion ?? ''))
        .sort();
      expect(ours, fen).toEqual(theirs);
    }
  });

  it('keeps the Zobrist key in sync with make/unmake', () => {
    const position = new Position();
    const chess = new Chess();
    // Deterministic pseudo-random walk.
    let seed = 12345;
    const next = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff);
    for (let ply = 0; ply < 60; ply++) {
      const legal = position.legalMoves();
      if (legal.length === 0) break;
      const move = legal[next() % legal.length];
      position.makeMove(move);
      expect(position.recomputedHash()).toEqual({ lo: position.hashLo, hi: position.hashHi });
      const uci = moveToUci(move);
      const chessMove = chess.moves({ verbose: true }).find((m) => m.from + m.to + (m.promotion ?? '') === uci);
      expect(chessMove, uci).toBeTruthy();
      chess.move(chessMove!);
      expect(position.fen()).toBe(chess.fen());
    }
  });

  it('detects insufficient material like chess.js does', () => {
    for (const fen of [
      'k7/8/8/8/8/8/8/K7 w - - 0 1',
      'k7/8/8/8/8/8/8/KB6 w - - 0 1',
      'k7/8/8/8/8/8/8/KN6 w - - 0 1',
      'k7/8/8/8/8/8/8/KNN5 w - - 0 1',
      'kb6/8/8/8/8/8/8/KB6 w - - 0 1',
      'k1b5/8/8/8/8/8/8/KB6 w - - 0 1',
    ]) {
      expect(new Position(fen).isInsufficientMaterial(), fen).toBe(new Chess(fen).isInsufficientMaterial());
    }
  });

  it('parses UCI moves with and without promotion', () => {
    expect(parseUci('e2e4')).toMatchObject({ from: 0x14, to: 0x34, promo: 0 });
    expect(parseUci('a7a8q')).toMatchObject({ promo: 5 });
    expect(parseUci('zz9z')).toBeNull();
    expect(squareName(0x74)).toBe('e8');
  });
});
