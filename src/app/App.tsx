import { useCallback, useEffect, useRef, useState } from 'react';
import type { Color, PieceSymbol, Square } from 'chess.js';
import { GameController } from '../game/GameController';
import { CLOCKS, DEFAULTS, LEVELS, loadSettings, resolveLimits, saveSettings, type Settings } from '../game/GameSettings';
import { ChessBoard, type Hint } from '../components/chess-board/ChessBoard';
import { PromotionDialog } from '../components/dialogs/PromotionDialog';
import { SettingsDialog } from '../components/dialogs/SettingsDialog';
import { MoveHistory } from '../components/moves/MoveHistory';
import { CapturedPieces } from '../components/game/CapturedPieces';
import { ChessClock } from '../components/game/ChessClock';
import { AnalysisPanel } from '../components/engine/AnalysisPanel';
import { EvaluationBar } from '../components/engine/EvaluationBar';
import { CustomEngineAdapter } from '../adapters/CustomEngineAdapter';
import { StockfishAdapter } from '../adapters/StockfishAdapter';
import type { ChessEngine, SearchInfo } from '../adapters/EngineAdapter';
import { useChessClock } from '../hooks/useChessClock';
import { playMoveSound } from '../utils/sound';

type Mode = 'hvh' | 'white' | 'black' | 'aivai';
type SearchValue = SearchInfo & { bestMove?: string | null };
/** Search output plus the FEN it was computed for, so the UI never shows a stale score. */
type Info = { fen: string; value: SearchValue } | null;

const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Material balance from White's point of view, using the captured lists. */
function materialText(capturedByWhite: PieceSymbol[], capturedByBlack: PieceSymbol[]): string {
  const balance =
    capturedByWhite.reduce((total, piece) => total + PIECE_VALUE[piece], 0) -
    capturedByBlack.reduce((total, piece) => total + PIECE_VALUE[piece], 0);
  if (balance === 0) return 'even';
  return `${balance > 0 ? 'White' : 'Black'} +${Math.abs(balance)}`;
}

export function App() {
  const game = useRef(new GameController()).current;
  const engine = useRef<ChessEngine | null>(null); // plays the AI's moves
  const analyst = useRef<ChessEngine | null>(null); // analysis + hints, always the built-in engine
  const [, tick] = useState(0);
  const refresh = useCallback(() => tick((n) => n + 1), []);

  const [settings, setSettings] = useState<Settings>(loadSettings);
  const patch = useCallback((p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p })), []);
  const [showSettings, setShowSettings] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [promo, setPromo] = useState<{ from: Square; to: Square } | null>(null);
  const [msg, setMsg] = useState('');
  const [mode, setMode] = useState<Mode>('white');
  const [thinking, setThinking] = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [info, setInfo] = useState<Info>(null);
  const [hint, setHint] = useState<Hint | null>(null);
  const [hintLoading, setHintLoading] = useState(false);
  const [clockName, setClockName] = useState('Off');
  const [paused, setPaused] = useState(false);
  const [flagged, setFlagged] = useState<Color | null>(null);
  const [gameId, setGameId] = useState(0);
  const [resultDismissed, setResultDismissed] = useState(false);

  const history = game.history();
  const status = game.status();
  const captured = game.captured();
  const fen = game.fen();
  const over = status.over || !!flagged;
  const turn = game.turn();
  const aiTurn = !over && (mode === 'aivai' || (mode === 'white' && turn === 'b') || (mode === 'black' && turn === 'w'));
  // Only show analysis that belongs to the position currently on the board.
  const visibleInfo = info && info.fen === fen ? info.value : null;

  const legalFrom = useCallback((square: Square) => game.legalMovesFrom(square), [game, fen]);
  const clockConfig = CLOCKS[clockName];
  const times = useChessClock(clockConfig, turn, history.length, history.length > 0 && !over && !paused, gameId, setFlagged);

  /* ------------------------------------------------------------ */
  /* Persistence and engine lifecycle                              */
  /* ------------------------------------------------------------ */

  useEffect(() => {
    saveSettings(settings);
    document.documentElement.dataset.theme = settings.theme;
  }, [settings]);

  useEffect(() => {
    let created: ChessEngine | null = null;
    try {
      created = settings.engine === 'stockfish' ? new StockfishAdapter() : new CustomEngineAdapter();
      setMsg('');
    } catch {
      created = null;
      setMsg('Engine unavailable in this browser');
    }
    engine.current = created;
    return () => {
      created?.dispose();
      if (engine.current === created) engine.current = null;
    };
  }, [settings.engine]);

  useEffect(() => {
    const worker = new CustomEngineAdapter();
    analyst.current = worker;
    return () => {
      worker.dispose();
      analyst.current = null;
    };
  }, []);

  /* ------------------------------------------------------------ */
  /* Sounds, hints and analysis resets                             */
  /* ------------------------------------------------------------ */

  const previousMoves = useRef(history.length);
  useEffect(() => {
    if (settings.sound && history.length > previousMoves.current) {
      playMoveSound(!!history.at(-1)?.captured);
    }
    previousMoves.current = history.length;
    setHint(null);
    setResultDismissed(false);
  }, [history.length, gameId, settings.sound]);

  /* ------------------------------------------------------------ */
  /* AI move                                                       */
  /* ------------------------------------------------------------ */

  useEffect(() => {
    if (!aiTurn || paused || over) return;
    const active = engine.current;
    if (!active) return;

    let cancelled = false;
    const limits = resolveLimits(settings);
    setThinking(true);

    active.setPosition(fen);
    active
      .search({ depth: limits.depth, timeMs: limits.timeMs, useBook: true }, (searchInfo) => {
        if (!cancelled) setInfo({ fen, value: searchInfo });
      })
      .then((result) => {
        if (cancelled || !result.bestMove) return;
        const move = game.moveUci(result.bestMove);
        if (!move) setMsg('Engine suggested an illegal move');
        setInfo({ fen, value: result });
        refresh();
      })
      .catch((error: Error) => {
        if (!cancelled && !/cancel|superseded/i.test(error.message)) setMsg(error.message);
      })
      .finally(() => {
        if (!cancelled) setThinking(false);
      });

    return () => {
      cancelled = true;
      setThinking(false);
      active.stop();
    };
  }, [aiTurn, paused, over, fen, settings.level, settings.depth, settings.timeMs, mode, gameId, game, refresh]);

  /* ------------------------------------------------------------ */
  /* Continuous analysis                                           */
  /* ------------------------------------------------------------ */

  useEffect(() => {
    if (!settings.analysis || aiTurn || over || paused) return;
    const active = analyst.current;
    if (!active) return;

    let cancelled = false;
    const timer = setTimeout(() => {
      active.setPosition(fen);
      setAnalysing(true);
      active
        .search({ depth: 18, timeMs: 900, useBook: false }, (searchInfo) => {
          if (!cancelled) setInfo({ fen, value: searchInfo });
        })
        .then((result) => {
          if (!cancelled) setInfo({ fen, value: result });
        })
        .catch((error: Error) => {
          if (!cancelled && !/cancel|superseded/i.test(error.message)) setMsg(error.message);
        })
        .finally(() => {
          if (!cancelled) setAnalysing(false);
        });
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
      active.stop();
      setAnalysing(false);
    };
  }, [settings.analysis, aiTurn, over, paused, fen, gameId]);

  /* ------------------------------------------------------------ */
  /* Actions                                                       */
  /* ------------------------------------------------------------ */

  const newGame = useCallback(() => {
    game.reset();
    engine.current?.newGame();
    analyst.current?.newGame();
    setFlagged(null);
    setGameId((n) => n + 1);
    setInfo(null);
    setHint(null);
    setPaused(false);
    setResultDismissed(false);
    setMsg('');
    refresh();
  }, [game, refresh]);

  const requestHint = useCallback(() => {
    const active = analyst.current;
    if (!active || over || aiTurn || thinking || hintLoading) return;
    setHintLoading(true);
    active.setPosition(fen);
    active
      .search({ depth: 20, timeMs: 1600, useBook: false }, (searchInfo) => setInfo({ fen, value: searchInfo }))
      .then((result) => {
        if (result.bestMove && result.bestMove.length >= 4) {
          setHint({
            from: result.bestMove.slice(0, 2) as Square,
            to: result.bestMove.slice(2, 4) as Square,
            san: result.pv[0] ?? result.bestMove,
          });
          setInfo({ fen, value: result });
        }
      })
      .catch((error: Error) => {
        if (!/cancel|superseded/i.test(error.message)) setMsg(error.message);
      })
      .finally(() => setHintLoading(false));
  }, [analyst, over, aiTurn, thinking, hintLoading, fen]);

  const onMove = useCallback(
    (from: Square, to: Square) => {
      if (game.legalMovesFrom(from).some((move) => move.to === to && move.promotion)) {
        setPromo({ from, to });
        return;
      }
      game.move(from, to);
      setMsg('');
      refresh();
    },
    [game, refresh],
  );

  const choosePromotion = (piece: PieceSymbol) => {
    if (promo) game.move(promo.from, promo.to, piece);
    setPromo(null);
    refresh();
  };

  const copy = (text: string, label: string) => navigator.clipboard?.writeText(text).then(() => setMsg(`${label} copied`));

  const importText = (kind: 'FEN' | 'PGN') => {
    const text = window.prompt(`Paste ${kind}`);
    if (!text) return;
    const ok = kind === 'FEN' ? game.loadFen(text) : game.loadPgn(text);
    setMsg(ok ? `${kind} loaded` : `Invalid ${kind}`);
    if (ok) {
      setFlagged(null);
      setGameId((n) => n + 1);
      setInfo(null);
      setHint(null);
    }
    refresh();
  };

  const undo = () => {
    game.undo();
    setFlagged(null);
    refresh();
  };

  const redo = () => {
    game.redo();
    refresh();
  };

  /* Keyboard shortcuts (ignored while typing). */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|SELECT|TEXTAREA)$/.test(target.tagName)) return;
      if (showSettings || promo) return;
      if (event.key === 'f') setFlipped((value) => !value);
      else if (event.key === 'n') newGame();
      else if (event.key === 'u' && !aiTurn && game.canUndo()) undo();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [showSettings, promo, aiTurn, newGame, game]);

  /* ------------------------------------------------------------ */
  /* Render                                                        */
  /* ------------------------------------------------------------ */

  const playerName = (color: Color) => {
    const isAi = mode === 'aivai' || (mode === 'white' && color === 'b') || (mode === 'black' && color === 'w');
    return isAi ? 'AI' : 'Player';
  };

  const statusText = thinking
    ? 'AI thinking…'
    : flagged
      ? `${flagged === 'w' ? 'Black' : 'White'} wins on time`
      : status.text;

  const boardClasses = [
    !settings.coordinates && 'no-coords',
    !settings.hints && 'no-hints',
    !settings.lastMove && 'no-last',
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <main className={'app' + (settings.animations ? '' : ' no-anim')}>
      <header>
        <div className="brand">
          <h1>
            ♞ Chess<span>Engine</span>
          </h1>
          <p className="tagline">chess.js rules · custom UCI engine in a Web Worker</p>
        </div>
        <div className="header-actions">
          <span className="pill">{settings.engine === 'stockfish' ? 'Stockfish' : 'Built-in engine'}</span>
          <button onClick={() => setShowSettings(true)} aria-label="Open settings">
            ⚙ Settings
          </button>
        </div>
      </header>

      <section className="layout">
        <aside className="panel game-panel">
          <h2>Game</h2>
          {clockConfig && (
            <>
              <ChessClock label={`Black · ${playerName('b')}`} ms={times.b} active={turn === 'b' && !over} />
              <ChessClock label={`White · ${playerName('w')}`} ms={times.w} active={turn === 'w' && !over} />
            </>
          )}
          <p className={'status' + (over ? ' over' : '')} aria-live="polite">
            {statusText}
          </p>
          <p className="muted">
            Move {Math.floor(history.length / 2) + 1} · {history.length} plies
          </p>

          <label>
            Mode
            <select
              value={mode}
              onChange={(event) => {
                const next = event.target.value as Mode;
                setMode(next);
                setFlipped(next === 'black');
              }}
            >
              <option value="hvh">Human vs Human</option>
              <option value="white">Play White vs AI</option>
              <option value="black">Play Black vs AI</option>
              <option value="aivai">AI vs AI</option>
            </select>
          </label>

          <label>
            Difficulty
            <select value={settings.level} onChange={(event) => patch({ level: event.target.value })}>
              {Object.entries(LEVELS).map(([name, level]) => (
                <option key={name} value={name}>
                  {level.label}
                </option>
              ))}
            </select>
          </label>

          <label>
            Clock
            <select
              value={clockName}
              onChange={(event) => {
                setClockName(event.target.value);
                setPaused(false);
              }}
            >
              {Object.keys(CLOCKS).map((name) => (
                <option key={name}>{name}</option>
              ))}
            </select>
          </label>

          <h3>Captured</h3>
          {captured.w.length + captured.b.length === 0 ? (
            <p className="muted small">Nothing captured yet.</p>
          ) : (
            <>
              <div className="material-line">
                <span>Material</span>
                <b>{materialText(captured.w, captured.b)}</b>
              </div>
              <CapturedPieces pieces={captured.w} color="b" />
              <CapturedPieces pieces={captured.b} color="w" />
            </>
          )}
        </aside>

        <div className="board-area">
          <div className="board-row">
            <EvaluationBar score={visibleInfo ? visibleInfo.score : null} flipped={flipped} />
            <div className="board-wrap">
              <ChessBoard
                board={game.board()}
                turn={turn}
                flipped={flipped}
                lastMove={history.at(-1)}
                checkSquare={game.kingInCheckSquare()}
                disabled={over || !!promo || aiTurn || paused}
                className={boardClasses}
                hint={hint}
                legalFrom={legalFrom}
                onMove={onMove}
              />
              {over && !resultDismissed && (
                <div className="result-overlay" role="status">
                  <div>
                    <strong>{statusText}</strong>
                    <span>
                      {history.length} plies · {mode === 'hvh' ? 'human vs human' : `${settings.level} AI`}
                    </span>
                    <div className="row">
                      <button onClick={newGame}>New game</button>
                      <button onClick={() => setResultDismissed(true)}>Review</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          <nav className="controls" aria-label="Game controls">
            <button disabled={!game.canUndo()} onClick={undo}>
              Undo
            </button>
            <button disabled={!game.canRedo()} onClick={redo}>
              Redo
            </button>
            <button onClick={newGame}>New game</button>
            <button onClick={() => setFlipped((value) => !value)}>Flip</button>
            {clockConfig && <button onClick={() => setPaused((value) => !value)}>{paused ? 'Resume' : 'Pause'}</button>}
            <button onClick={requestHint} disabled={over || aiTurn || thinking || hintLoading}>
              {hintLoading ? 'Thinking…' : 'Hint'}
            </button>
            <button onClick={() => copy(fen, 'FEN')}>Copy FEN</button>
            <button onClick={() => copy(game.pgn(), 'PGN')}>Copy PGN</button>
            <button onClick={() => importText('FEN')}>Load FEN</button>
            <button onClick={() => importText('PGN')}>Load PGN</button>
          </nav>

          <p className="controls-message">
            {hint && (
              <span className="hint-text">
                Hint: <b>{hint.san}</b> ({hint.from} → {hint.to})
              </span>
            )}
            <span
              className={/unavailable|failed|Invalid|illegal|did not|Engine suggested/i.test(msg) ? 'error' : 'muted'}
              role={/unavailable|failed|Invalid|illegal|did not|Engine suggested/i.test(msg) ? 'alert' : 'status'}
            >
              {msg}
            </span>
          </p>
        </div>

        <div className="side">
          <AnalysisPanel
            info={visibleInfo}
            thinking={thinking}
            analysing={analysing}
            engine={
              settings.engine === 'stockfish' ? 'Analysis: built-in · Play: Stockfish' : 'Arena Chess Engine · UCI'
            }
          />
          <aside className="panel moves-panel">
            <div className="panel-head">
              <h2>Moves</h2>
              <span className="pill">{history.length}</span>
            </div>
            <MoveHistory moves={history} />
          </aside>
        </div>
      </section>

      <footer className="footer">
        <span>Rules by chess.js · 0x88 board, perft-verified move generator, Zobrist TT, alpha-beta search</span>
        <span className="muted">Keys: F flip · N new game · U undo</span>
      </footer>

      {promo && <PromotionDialog color={turn} onPick={choosePromotion} />}
      {showSettings && (
        <SettingsDialog
          s={settings}
          patch={patch}
          onClose={() => setShowSettings(false)}
          onReset={() => setSettings(DEFAULTS)}
        />
      )}
    </main>
  );
}
