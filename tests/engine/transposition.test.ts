import { describe, expect, it } from 'vitest';
import { Searcher } from '../../src/engine/search/Search';

describe('transposition table', () => {
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3';

  it('fills up during a search', () => {
    const searcher = new Searcher();
    const result = searcher.searchSync(fen, { depth: 4, timeMs: 30_000 });
    expect(result.bestMove).toBeTruthy();
    expect(searcher.tt.size).toBeGreaterThan(100);
    expect(searcher.tt.hashfull()).toBeGreaterThan(0);
  });

  it('a warm table keeps the score and searches fewer nodes', () => {
    const searcher = new Searcher();
    const cold = searcher.searchSync(fen, { depth: 4, timeMs: 30_000 });
    const warm = searcher.searchSync(fen, { depth: 4, timeMs: 30_000 });
    expect(warm.score).toBe(cold.score);
    expect(warm.nodes).toBeLessThanOrEqual(cold.nodes);
  });

  it('clear() empties the table', () => {
    const searcher = new Searcher();
    searcher.searchSync(fen, { depth: 2, timeMs: 30_000 });
    expect(searcher.tt.size).toBeGreaterThan(0);
    searcher.clear();
    expect(searcher.tt.size).toBe(0);
  });
});
