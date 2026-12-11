import { describe, expect, it } from 'vitest';
import { Position } from '../../src/engine/board/Position';
import { evaluate, evaluateWhite } from '../../src/engine/evaluation/Evaluation';
import { START_FEN } from '../../src/engine/board/types';

const ev = (fen: string) => evaluate(new Position(fen));
const white = (fen: string) => evaluateWhite(new Position(fen));

/** Mirror a FEN vertically and swap colours, then flip the side to move. */
function mirrorFen(fen: string): string {
  const [placement, turn, castling, ep, half, full] = fen.split(' ');
  const swap = (ch: string) => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase());
  const rows = placement.split('/').reverse().map((row) =>
    row
      .split('')
      .map((ch) => (/\d/.test(ch) ? ch : swap(ch)))
      .join(''),
  );
  const mirroredCastling = castling
    .split('')
    .map((ch) => swap(ch))
    .join('');
  const epSquare = ep === '-' ? '-' : ep[0] + (9 - Number(ep[1]));
  return [rows.join('/'), turn === 'w' ? 'b' : 'w', mirroredCastling || '-', epSquare, half, full].join(' ');
}

describe('evaluation', () => {
  it('start position is balanced', () => {
    expect(evaluate(new Position(START_FEN))).toBe(10); // tempo only
    expect(evaluateWhite(new Position(START_FEN))).toBe(10);
  });

  it('is symmetric under colour mirroring', () => {
    const fens = [
      'r1bqkbnr/pppp1ppp/2n5/4p3/4P3/5N2/PPPP1PPP/RNBQKB1R w KQkq - 2 3',
      'r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq - 0 1',
      '8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 b - - 0 1',
    ];
    for (const fen of fens) {
      expect(ev(fen), fen).toBe(ev(mirrorFen(fen)));
      expect(white(fen), fen).toBe(-white(mirrorFen(fen)));
    }
  });

  it('values extra material from the side to move', () => {
    expect(ev('4k3/8/8/8/8/8/8/Q3K3 w - - 0 1')).toBeGreaterThan(800);
    expect(ev('4k3/8/8/8/8/8/8/Q3K3 b - - 0 1')).toBeLessThan(-800);
  });

  it('penalises doubled and isolated pawns', () => {
    expect(ev('4k3/8/8/8/8/P7/P7/4K3 w - - 0 1')).toBeLessThan(ev('4k3/8/8/8/8/8/PP6/4K3 w - - 0 1'));
    expect(ev('4k3/8/8/8/8/8/P1P5/4K3 w - - 0 1')).toBeLessThan(ev('4k3/8/8/8/8/8/PP6/4K3 w - - 0 1'));
  });

  it('rewards a passed pawn', () => {
    expect(ev('4k3/8/4P3/8/8/8/8/4K3 w - - 0 1')).toBeGreaterThan(ev('4k3/4p3/4P3/8/8/8/8/4K3 w - - 0 1') + 60);
  });

  it('rewards the bishop pair', () => {
    expect(ev('4k3/8/8/8/8/8/8/2B1KB2 w - - 0 1')).toBeGreaterThan(ev('4k3/8/8/8/8/8/8/2B1K1N1 w - - 0 1') + 20);
  });

  it('rewards centralised knights through mobility and piece-square terms', () => {
    const centre = white('4k3/8/8/8/3N4/8/8/4K3 w - - 0 1');
    const corner = white('4k3/8/8/8/8/8/8/N3K3 w - - 0 1');
    expect(centre).toBeGreaterThan(corner + 40);
  });

  it('keeps the king safer in the middlegame than in an endgame', () => {
    const exposed = white('4k3/8/8/8/4K3/8/8/8 w - - 0 1');
    const castled = white('4k3/8/8/8/8/8/5PPP/6K1 w - - 0 1');
    expect(castled).toBeGreaterThan(exposed);
  });
});
