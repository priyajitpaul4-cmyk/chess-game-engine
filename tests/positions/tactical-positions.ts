/** Positions with a single clearly best move, used by the engine tests. */
export interface TacticalPosition {
  name: string;
  fen: string;
  bestUci: string | string[];
  depth: number;
  /** True when the best move delivers mate. */
  mate?: boolean;
}

export const TACTICS: TacticalPosition[] = [
  {
    name: 'back-rank mate',
    fen: '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1',
    bestUci: 'a1a8',
    depth: 3,
    mate: true,
  },
  {
    name: "scholar's mate",
    fen: 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4',
    bestUci: 'h5f7',
    depth: 3,
    mate: true,
  },
  {
    name: 'queen mate on the eighth rank',
    fen: '7k/8/6K1/8/8/8/8/Q7 w - - 0 1',
    bestUci: ['a1a8', 'a1g7'],
    depth: 3,
    mate: true,
  },
  {
    name: 'win a hanging queen',
    fen: '4k3/8/8/3q4/8/8/8/3RK3 w - - 0 1',
    bestUci: 'd1d5',
    depth: 4,
  },
  {
    name: 'promote with check and win',
    fen: '8/P6k/8/8/8/8/8/K6R w - - 0 1',
    bestUci: 'a7a8q',
    depth: 4,
  },
];
