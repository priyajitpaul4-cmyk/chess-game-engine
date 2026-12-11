import { Chess } from 'chess.js';

/**
 * A tiny hand-written opening book. Positions are keyed by the first four
 * FEN fields, so transpositions reach the same entry no matter how the line
 * was reached. Lines are stored in SAN because that is how humans write
 * them; the book converts to UCI when asked.
 */
const LINES = [
  'e4 e5 Nf3 Nc6 Bc4 Bc5',
  'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7',
  'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6',
  'e4 e6 d4 d5 Nc3 Nf6',
  'd4 d5 c4 e6 Nc3 Nf6',
  'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6',
  'd4 d5 c4 c6 Nf3 Nf6',
];

const key = (chess: Chess) => chess.fen().split(' ').slice(0, 4).join(' ');

const book = new Map<string, string[]>();
for (const line of LINES) {
  const chess = new Chess();
  for (const san of line.split(' ')) {
    const positionKey = key(chess);
    const move = chess.move(san);
    const entry = book.get(positionKey) ?? [];
    if (!entry.includes(move.from + move.to + (move.promotion ?? ''))) {
      entry.push(move.from + move.to + (move.promotion ?? ''));
    }
    book.set(positionKey, entry);
  }
}

/** A random book move in UCI notation, or null when out of book. */
export function bookMoveUci(fen: string): string | null {
  let positionKey: string;
  try {
    positionKey = key(new Chess(fen));
  } catch {
    return null;
  }
  const options = book.get(positionKey);
  if (!options || options.length === 0) return null;
  return options[Math.floor(Math.random() * options.length)];
}

/** Number of distinct positions covered (used in docs/tests). */
export function bookSize(): number {
  return book.size;
}

export { LINES as bookLines };
