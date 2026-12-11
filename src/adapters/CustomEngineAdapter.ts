import { MATE as MATE_SCORE } from '../engine/search/Search';
import { uciPvToSan } from '../utils/notation';
import type { ChessEngine, SearchInfo, SearchOptions, SearchResult } from './EngineAdapter';

const MATE = MATE_SCORE;
const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

interface Request {
  options: SearchOptions;
  onInfo?: (info: SearchInfo) => void;
  resolve: (result: SearchResult) => void;
  reject: (error: Error) => void;
}

interface Pending extends Request {
  timer: ReturnType<typeof setTimeout>;
}

/**
 * UCI client for the custom engine worker.
 *
 * Only UCI text crosses the worker boundary (`position`, `go`, `stop`, and
 * `info`/`bestmove` replies), so the engine stays reusable from any UCI GUI.
 *
 * A UCI engine handles one search at a time, so requests are queued. A new
 * request cancels the one in flight with `stop`; the engine's final
 * `bestmove` then releases the queue. This lets the UI stop analysis, start
 * an AI move and ask for a hint without ever racing the worker.
 */
export class CustomEngineAdapter implements ChessEngine {
  readonly name = 'Custom Engine';

  private worker: Worker;
  private fen = START_FEN;
  private pending?: Pending;
  private queue: Request[] = [];
  private awaitingStop = false;
  private lastInfo: SearchInfo = { depth: 0, score: 0, nodes: 0, timeMs: 0, pv: [] };

  constructor() {
    this.worker = this.spawn();
  }

  private spawn(): Worker {
    const worker = new Worker(new URL('../workers/chessEngine.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent) => this.receive(String(event.data));
    worker.onerror = () => this.failAll(new Error('Engine worker failed to start'));
    worker.postMessage('uci');
    worker.postMessage('isready');
    return worker;
  }

  private sign(): number {
    return this.fen.split(' ')[1] === 'w' ? 1 : -1;
  }

  private receive(line: string): void {
    if (line.startsWith('info ')) {
      if (line.includes(' pv ')) this.handleInfo(line);
      return;
    }
    if (!line.startsWith('bestmove')) return;

    const move = line.split(/\s+/)[1];
    if (this.awaitingStop) {
      // This bestmove belongs to the search we cancelled; ignore it.
      this.awaitingStop = false;
      this.pump();
      return;
    }

    const pending = this.pending;
    this.pending = undefined;
    if (!pending) return;
    clearTimeout(pending.timer);
    pending.resolve({
      ...this.lastInfo,
      bestMove: move && move !== '0000' && move !== '(none)' ? move : null,
    });
    this.pump();
  }

  private handleInfo(line: string): void {
    const tokens = line.split(/\s+/);
    let depth = 0;
    let seldepth = 0;
    let nodes = 0;
    let timeMs = 0;
    let nps = 0;
    let score = 0;
    let pv: string[] = [];

    for (let i = 1; i < tokens.length; i++) {
      switch (tokens[i]) {
        case 'depth':
          depth = Number(tokens[++i]) || 0;
          break;
        case 'seldepth':
          seldepth = Number(tokens[++i]) || 0;
          break;
        case 'nodes':
          nodes = Number(tokens[++i]) || 0;
          break;
        case 'time':
          timeMs = Number(tokens[++i]) || 0;
          break;
        case 'nps':
          nps = Number(tokens[++i]) || 0;
          break;
        case 'score': {
          const kind = tokens[++i];
          const value = Number(tokens[++i]) || 0;
          // UCI mate distance is in moves; convert to the engine's internal scale.
          score = kind === 'mate' ? Math.sign(value) * (MATE - 2 * Math.abs(value) + 1) : value;
          break;
        }
        case 'pv':
          pv = tokens.slice(i + 1);
          i = tokens.length;
          break;
        default:
          break;
      }
    }

    this.lastInfo = {
      depth,
      seldepth,
      score: score * this.sign(),
      nodes,
      timeMs,
      nps,
      pv: uciPvToSan(this.fen, pv),
    };
    this.pending?.onInfo?.(this.lastInfo);
  }

  private failAll(error: Error): void {
    if (this.pending) {
      clearTimeout(this.pending.timer);
      const pending = this.pending;
      this.pending = undefined;
      pending.reject(error);
    }
    for (const request of this.queue.splice(0)) request.reject(error);
  }

  private pump(): void {
    if (this.pending || this.awaitingStop || this.queue.length === 0) return;
    const request = this.queue.shift()!;
    this.lastInfo = { depth: 0, score: 0, nodes: 0, timeMs: 0, pv: [] };

    const timeMs = Math.max(50, Math.round(request.options.timeMs));
    const timer = setTimeout(() => {
      if (this.pending && this.pending.timer === timer) {
        this.restartWorker(new Error('Engine did not answer in time'));
      }
    }, timeMs + 10_000);

    this.pending = { ...request, timer };
    this.worker.postMessage(`setoption name OwnBook value ${request.options.useBook}`);
    this.worker.postMessage(`position fen ${this.fen}`);
    this.worker.postMessage(`go depth ${Math.max(1, Math.round(request.options.depth))} movetime ${timeMs}`);
  }

  /** Drop the in-flight search, then start the next queued one. */
  private cancelPending(reason: string): void {
    const pending = this.pending;
    if (!pending) return;
    clearTimeout(pending.timer);
    this.pending = undefined;
    pending.reject(new Error(reason));
    this.awaitingStop = true;
    this.worker.postMessage('stop');
  }

  private restartWorker(error: Error): void {
    this.failAll(error);
    this.worker.terminate();
    this.worker = this.spawn();
    this.awaitingStop = false;
    this.pump();
  }

  newGame(): void {
    this.worker.postMessage('ucinewgame');
  }

  setPosition(fen: string): void {
    this.fen = fen;
  }

  search(options: SearchOptions, onInfo?: (info: SearchInfo) => void): Promise<SearchResult> {
    if (this.pending) this.cancelPending('Search superseded');
    return new Promise<SearchResult>((resolve, reject) => {
      this.queue.push({ options, onInfo, resolve, reject });
      this.pump();
    });
  }

  stop(): void {
    this.cancelPending('Search cancelled');
    for (const request of this.queue.splice(0)) request.reject(new Error('Search cancelled'));
  }

  dispose(): void {
    this.failAll(new Error('Engine disposed'));
    this.worker.postMessage('quit');
    this.worker.terminate();
  }
}
