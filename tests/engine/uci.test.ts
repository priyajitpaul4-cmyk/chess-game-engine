import { describe, expect, it } from 'vitest';
import { Position } from '../../src/engine/board/Position';
import { START_FEN } from '../../src/engine/board/types';
import { UciEngine } from '../../src/engine/uci/UciEngine';

async function waitFor(predicate: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error('timed out waiting for UCI output');
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

const bestmove = (lines: string[]) => lines.filter((l) => l.startsWith('bestmove')).at(-1)?.split(' ')[1];

describe('UCI protocol', () => {
  it('answers uci/isready', async () => {
    const lines: string[] = [];
    const engine = new UciEngine((line) => lines.push(line));
    await engine.handle('uci');
    await engine.handle('isready');
    expect(lines.some((l) => l.startsWith('id name'))).toBe(true);
    expect(lines).toContain('uciok');
    expect(lines).toContain('readyok');
  });

  it('applies position moves and returns a legal bestmove with info lines', async () => {
    const lines: string[] = [];
    const engine = new UciEngine((line) => lines.push(line));
    await engine.handle('position startpos moves e2e4 e7e5 g1f3');
    await engine.handle('go depth 3 movetime 10000');
    await waitFor(() => lines.some((l) => l.startsWith('bestmove')));

    const position = new Position('rnbqkbnr/pppp1ppp/8/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2');
    const move = bestmove(lines);
    expect(move).toBeTruthy();
    expect(position.isLegalUci(move!)).toBe(true);

    const info = lines.filter((l) => l.startsWith('info depth'));
    expect(info.length).toBeGreaterThan(0);
    expect(info.some((l) => l.includes(' pv '))).toBe(true);
    expect(info.at(-1)).toMatch(/score (cp -?\d+|mate -?\d+)/);
  });

  it('reports mate scores in moves', async () => {
    const lines: string[] = [];
    const engine = new UciEngine((line) => lines.push(line));
    await engine.handle('position fen 6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1');
    await engine.handle('go depth 3 movetime 10000');
    await waitFor(() => lines.some((l) => l.startsWith('bestmove')));
    expect(lines.some((l) => l.includes('score mate 1'))).toBe(true);
    expect(bestmove(lines)).toBe('a1a8');
  });

  it('reports problems instead of crashing', async () => {
    const lines: string[] = [];
    const engine = new UciEngine((line) => lines.push(line));
    await engine.handle('position fen not-a-fen');
    await engine.handle('position startpos moves e2e4 e2e4');
    expect(lines.some((l) => l.includes('invalid fen'))).toBe(true);
    expect(lines.some((l) => l.includes('illegal move'))).toBe(true);
  });

  it('plays a book move when OwnBook is enabled', async () => {
    const lines: string[] = [];
    const engine = new UciEngine((line) => lines.push(line), { book: () => 'e2e4' });
    await engine.handle('setoption name OwnBook value true');
    await engine.handle('position startpos');
    await engine.handle('go depth 5 movetime 10000');
    await waitFor(() => lines.some((l) => l.startsWith('bestmove')));
    expect(lines.some((l) => l.includes('book move e2e4'))).toBe(true);
    expect(bestmove(lines)).toBe('e2e4');
  });

  it('stops a long search promptly', async () => {
    const lines: string[] = [];
    const engine = new UciEngine((line) => lines.push(line));
    await engine.handle('position startpos');
    await engine.handle('go depth 64 movetime 60000');
    await engine.handle('stop');
    await waitFor(() => lines.some((l) => l.startsWith('bestmove')), 3000);
    expect(new Position(START_FEN).isLegalUci(bestmove(lines)!)).toBe(true);
  });

  it('treats unknown commands as info strings', async () => {
    const lines: string[] = [];
    const engine = new UciEngine((line) => lines.push(line));
    await engine.handle('makecoffee');
    expect(lines[0]).toContain('unknown command');
  });
});
