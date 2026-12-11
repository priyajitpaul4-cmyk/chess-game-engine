import { describe, expect, it } from 'vitest';
import { Position } from '../../src/engine/board/Position';
import { START_FEN } from '../../src/engine/board/types';
import { bookMoveUci, bookSize } from '../../src/engine/opening/OpeningBook';
import { MATE, Searcher } from '../../src/engine/search/Search';
import { TACTICS } from '../positions/tactical-positions';

describe('search', () => {
  for (const tactic of TACTICS) {
    it(`finds the best move: ${tactic.name}`, async () => {
      const result = await new Searcher().search(tactic.fen, { depth: tactic.depth, timeMs: 20_000 });
      const expected = Array.isArray(tactic.bestUci) ? tactic.bestUci : [tactic.bestUci];
      expect(expected).toContain(result.bestMove);
      if (tactic.mate) expect(result.score).toBeGreaterThan(MATE - 10);
    });
  }

  it('reports mate distance with the right sign for the side to move', async () => {
    const winning = await new Searcher().search(TACTICS[0].fen, { depth: 3, timeMs: 20_000 });
    expect(winning.score).toBeGreaterThan(MATE - 10);
    const losingFen = 'R5k1/5ppp/8/8/8/8/5PPP/6K1 b - - 0 1';
    const losing = await new Searcher().search(losingFen, { depth: 3, timeMs: 20_000 });
    expect(losing.score).toBeLessThan(-(MATE - 10));
  });

  it('iterative deepening reports each completed depth and a principal variation', async () => {
    const depths: number[] = [];
    const result = await new Searcher().search(START_FEN, { depth: 4, timeMs: 30_000 }, (info) => depths.push(info.depth));
    expect(depths).toEqual([1, 2, 3, 4]);
    expect(result.pv.length).toBeGreaterThan(0);
    expect(result.nodes).toBeGreaterThan(0);
    expect(result.seldepth).toBeGreaterThanOrEqual(result.depth);
    expect(result.nps).toBeGreaterThan(0);
  });

  it('respects the time limit but still returns a legal move', async () => {
    const started = Date.now();
    const result = await new Searcher().search(START_FEN, { depth: 64, timeMs: 200 });
    expect(Date.now() - started).toBeLessThan(5000);
    expect(result.bestMove).toBeTruthy();
    expect(new Position(START_FEN).isLegalUci(result.bestMove!)).toBe(true);
  });

  it('returns no move for a terminal position', () => {
    const stalemate = '7k/5Q2/6K1/8/8/8/8/8 b - - 0 1';
    const result = new Searcher().searchSync(stalemate, { depth: 3, timeMs: 5000 });
    expect(result.bestMove).toBeNull();
    expect(result.score).toBe(0);
  });

  it('scores a fifty-move draw as 0', async () => {
    const drawn = '4k3/8/8/8/8/8/8/R3K3 w - - 100 80';
    const result = await new Searcher().search(drawn, { depth: 4, timeMs: 5000 });
    expect(result.score).toBe(0);
    expect(result.bestMove).toBeNull();
  });

  it('reuses the transposition table across searches', () => {
    const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';
    const searcher = new Searcher();
    const cold = searcher.searchSync(fen, { depth: 4, timeMs: 30_000 });
    const warm = searcher.searchSync(fen, { depth: 4, timeMs: 30_000 });
    expect(warm.score).toBe(cold.score);
    expect(searcher.tt.size).toBeGreaterThan(0);
    searcher.clear();
    expect(searcher.tt.size).toBe(0);
  });
});

describe('opening book', () => {
  it('returns a legal first move for the start position', () => {
    const move = bookMoveUci(START_FEN);
    expect(move).toBeTruthy();
    expect(new Position(START_FEN).isLegalUci(move!)).toBe(true);
  });

  it('covers several openings and stays empty out of book', () => {
    expect(bookSize()).toBeGreaterThan(20);
    expect(bookMoveUci('4k3/8/8/8/8/8/8/4K2R w - - 0 1')).toBeNull();
  });
});
