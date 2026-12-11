export interface SearchOptions {
  depth: number;
  timeMs: number;
  useBook: boolean;
}

/** Score is in centipawns from White's point of view; |score| > 99000 means mate. */
export interface SearchInfo {
  depth: number;
  seldepth?: number;
  score: number;
  nodes: number;
  timeMs: number;
  nps?: number;
  pv: string[];
}

export interface SearchResult extends SearchInfo {
  bestMove: string | null;
}

/** The only engine surface the UI and GameController know about. */
export interface ChessEngine {
  readonly name: string;
  newGame(): void;
  setPosition(fen: string): void;
  search(opts: SearchOptions, onInfo?: (info: SearchInfo) => void): Promise<SearchResult>;
  stop(): void;
  dispose(): void;
}
