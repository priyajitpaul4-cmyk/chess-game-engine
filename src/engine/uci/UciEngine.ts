import { Position } from '../board/Position';
import { QUEEN, START_FEN, moveToUci, parseUci, unpackMove } from '../board/types';
import { MATE_THRESHOLD, MATE, SearchInfo, Searcher } from '../search/Search';

export interface UciEngineOptions {
  name?: string;
  author?: string;
  /** Opening-book lookup returning a UCI move, or null. Injected by the worker. */
  book?: (fen: string) => string | null;
}

interface GoLimits {
  depth: number;
  movetime: number;
  infinite: boolean;
}

/**
 * A small but genuine UCI front end.
 *
 * The worker only forwards strings to `handle`, which means the whole
 * protocol can be unit-tested in Node without a Worker. Replies are plain
 * UCI text: `uciok`, `readyok`, `info ...`, `bestmove ...`.
 */
export class UciEngine {
  private readonly searcher = new Searcher();
  private readonly output: (line: string) => void;
  private readonly name: string;
  private readonly author: string;
  private readonly book?: (fen: string) => string | null;

  private position = new Position();
  private searching = false;
  private useBook = false;

  constructor(output: (line: string) => void, options: UciEngineOptions = {}) {
    this.output = output;
    this.name = options.name ?? 'Arena Chess Engine';
    this.author = options.author ?? 'Chess Game + Engine project';
    this.book = options.book;
  }

  get fen(): string {
    return this.position.fen();
  }

  get isSearching(): boolean {
    return this.searching;
  }

  /** Handle one UCI command line. `go` starts a search and returns immediately. */
  async handle(line: string): Promise<void> {
    const tokens = line.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) return;
    const command = tokens[0];
    const rest = tokens.slice(1);

    switch (command) {
      case 'uci':
        this.output(`id name ${this.name}`);
        this.output(`id author ${this.author}`);
        this.output('option name OwnBook type check default false');
        this.output('uciok');
        break;
      case 'isready':
        this.output('readyok');
        break;
      case 'ucinewgame':
        this.searcher.clear();
        this.position = new Position(START_FEN);
        break;
      case 'setoption':
        this.setOption(rest);
        break;
      case 'position':
        this.setPosition(rest);
        break;
      case 'go':
        this.go(rest);
        break;
      case 'stop':
        this.searcher.requestStop();
        break;
      case 'quit':
        this.searcher.requestStop();
        break;
      case 'd':
        this.output(`info string fen ${this.position.fen()}`);
        break;
      case 'eval':
        this.output(`info string eval is computed by the search; use "go depth 1"`);
        break;
      default:
        this.output(`info string unknown command ${command}`);
    }
  }

  private setOption(rest: string[]): void {
    // setoption name <id> [value <x>]
    const nameIndex = rest.indexOf('name');
    const valueIndex = rest.indexOf('value');
    if (nameIndex < 0) return;
    const name = rest.slice(nameIndex + 1, valueIndex < 0 ? undefined : valueIndex).join(' ');
    const value = valueIndex < 0 ? '' : rest.slice(valueIndex + 1).join(' ');
    if (name.toLowerCase() === 'ownbook') this.useBook = value.toLowerCase() === 'true';
  }

  private setPosition(rest: string[]): void {
    const movesIndex = rest.indexOf('moves');
    const head = movesIndex < 0 ? rest : rest.slice(0, movesIndex);
    const moves = movesIndex < 0 ? [] : rest.slice(movesIndex + 1);

    let fen: string;
    if (head[0] === 'startpos') fen = START_FEN;
    else if (head[0] === 'fen') fen = head.slice(1).join(' ');
    else {
      this.output('info string position needs "startpos" or "fen"');
      return;
    }

    try {
      this.position = new Position(fen);
    } catch (error) {
      this.output(`info string invalid fen: ${(error as Error).message}`);
      return;
    }

    for (const uci of moves) {
      if (!this.applyMove(uci)) {
        this.output(`info string illegal move ${uci}`);
        break;
      }
    }
  }

  private applyMove(uci: string): boolean {
    const parsed = parseUci(uci);
    if (!parsed) return false;
    const legal = this.position.legalMoves();
    const match =
      legal.find((m) => m.from === parsed.from && m.to === parsed.to && m.promo === parsed.promo) ??
      (parsed.promo === 0
        ? legal.find((m) => m.from === parsed.from && m.to === parsed.to && m.promo === QUEEN)
        : undefined);
    if (!match) return false;
    this.position.makePacked(
      (match.from & 0x7f) | ((match.to & 0x7f) << 7) | ((match.promo & 0xf) << 14) | ((match.flags & 0x3f) << 18),
    );
    return true;
  }

  private go(rest: string[]): void {
    if (this.searching) return;
    const limits = this.parseGo(rest);

    if (this.useBook && this.book) {
      const bookMove = this.book(this.position.fen());
      if (bookMove && this.position.isLegalUci(bookMove)) {
        this.output(`info string book move ${bookMove}`);
        this.output(`bestmove ${bookMove}`);
        return;
      }
    }

    this.searching = true;
    void this.searcher
      .search(this.position, { depth: limits.depth, timeMs: limits.movetime }, (info) => this.info(info))
      .then((result) => {
        this.output(`bestmove ${result.bestMove ?? '0000'}`);
      })
      .catch((error) => {
        this.output(`info string search error ${(error as Error).message}`);
        this.output('bestmove 0000');
      })
      .finally(() => {
        this.searching = false;
      });
  }

  private parseGo(rest: string[]): GoLimits {
    const numbers = new Map<string, number>();
    for (let i = 0; i < rest.length; i++) {
      const value = Number(rest[i + 1]);
      if (Number.isFinite(value)) numbers.set(rest[i], value);
    }

    const depth = rest.includes('infinite') ? 64 : Math.min(64, Math.max(1, numbers.get('depth') ?? 64));
    let movetime = numbers.get('movetime') ?? 0;

    if (!movetime && !rest.includes('infinite')) {
      const white = this.position.turn === 0;
      const remaining = numbers.get(white ? 'wtime' : 'btime') ?? 0;
      const increment = numbers.get(white ? 'winc' : 'binc') ?? 0;
      if (remaining > 0) {
        movetime = Math.max(50, Math.min(Math.floor(remaining / 30 + increment * 0.8), Math.floor(remaining * 0.8)));
      }
    }
    if (rest.includes('infinite')) movetime = 24 * 60 * 60 * 1000;
    if (!movetime) movetime = 1000;

    return { depth, movetime, infinite: rest.includes('infinite') };
  }

  private info(info: SearchInfo): void {
    this.output(
      `info depth ${info.depth} seldepth ${info.seldepth} score ${scoreText(info.score)} ` +
        `nodes ${info.nodes} nps ${info.nps} hashfull ${info.hashfull} time ${info.timeMs}` +
        (info.pv.length ? ` pv ${info.pv.join(' ')}` : ''),
    );
  }
}

function scoreText(score: number): string {
  if (score > MATE_THRESHOLD) return `mate ${Math.ceil((MATE - score) / 2)}`;
  if (score < -MATE_THRESHOLD) return `mate -${Math.ceil((MATE + score) / 2)}`;
  return `cp ${score}`;
}

/** Small helper so tests can read a PV as SAN-free UCI moves. */
export function pvToUci(pv: number[]): string[] {
  return pv.map((packed) => moveToUci(unpackMove(packed)));
}
