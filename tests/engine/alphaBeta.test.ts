import { describe, expect, it } from 'vitest';
import { Position } from '../../src/engine/board/Position';
import { evaluate } from '../../src/engine/evaluation/Evaluation';
import { MATE, Searcher } from '../../src/engine/search/Search';

/** Reference negamax: full width, no pruning, no heuristics, no quiescence. */
function brute(position: Position, depth: number, ply = 0): number {
  const legal = position.legalMoves();
  if (legal.length === 0) return position.inCheck() ? -MATE + ply : 0;
  if (depth === 0) return evaluate(position);
  let best = -Infinity;
  for (const move of legal) {
    position.makeMove(move);
    best = Math.max(best, -brute(position, depth - 1, ply + 1));
    position.unmakeMove();
  }
  return best;
}

function bruteNodes(position: Position, depth: number): number {
  let nodes = 0;
  const walk = (d: number) => {
    nodes++;
    if (d === 0) return;
    for (const move of position.legalMoves()) {
      position.makeMove(move);
      walk(d - 1);
      position.unmakeMove();
    }
  };
  walk(depth);
  return nodes;
}

// Only kings and pawns: no captures or checks are reachable, so quiescence
// and check extensions never fire and the trees are directly comparable.
const QUIET = '4k3/8/8/8/8/8/4PPPP/4K3 w - - 0 1';

describe('alpha-beta pruning', () => {
  it('returns the same score as unpruned negamax', () => {
    const position = new Position(QUIET);
    const searcher = new Searcher({ nullMove: false, lateMoveReductions: false });
    const result = searcher.searchSync(position, { depth: 3, timeMs: 30_000 });
    expect(result.score).toBe(brute(new Position(QUIET), 3));
  });

  it('visits fewer nodes than the unpruned tree', () => {
    const searcher = new Searcher({ nullMove: false, lateMoveReductions: false });
    searcher.searchSync(QUIET, { depth: 3, timeMs: 30_000 });
    expect(searcher.nodes).toBeLessThan(bruteNodes(new Position(QUIET), 3));
  });

  it('finds mate scores that agree with a full-width mate search', () => {
    const mateInOne = '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1';
    const searcher = new Searcher();
    const result = searcher.searchSync(mateInOne, { depth: 3, timeMs: 30_000 });
    expect(result.bestMove).toBe('a1a8');
    expect(result.score).toBe(MATE - 1);
    expect(brute(new Position(mateInOne), 2)).toBeGreaterThan(90000);
  });
});
