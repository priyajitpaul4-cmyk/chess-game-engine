# Architecture

```mermaid
flowchart TD
  subgraph UI["React UI"]
    App[App.tsx] --> Board[ChessBoard]
    App --> Clock[ChessClock]
    App --> Moves[MoveHistory]
    App --> Panel[AnalysisPanel]
    App --> Bar[EvaluationBar]
    App --> Dialogs[Promotion / Settings]
  end

  App --> GC["GameController (chess.js)"]
  App --> EA["ChessEngine interface"]
  EA --> CA[CustomEngineAdapter]
  EA --> SA[StockfishAdapter]

  CA -- "UCI text: position / go / stop" --> W[Web Worker]
  W --> UE[UciEngine]
  UE --> S[Searcher]
  S --> Position["Position (0x88, Zobrist)"]
  S --> Eval[Evaluation]
  S --> TT[TranspositionTable]
  UE --> Book[Opening book]
  SA -- "UCI text" --> SF[stockfish.js]

  GC -- "FEN" --> App
  CA -- "info / bestmove" --> App
  SA -- "info / bestmove" --> App
```

## Layers

| Layer | Code | Rule |
|---|---|---|
| Presentation | `src/components` | no rules, no engine calls; props in, events out |
| Application | `src/app/App.tsx` | owns UI state, asks the adapters for moves/analysis |
| Rules | `src/game/GameController.ts` | wraps chess.js; throws never escape |
| Engine boundary | `src/adapters` | one interface, UCI text or Stockfish behind it |
| Protocol | `src/engine/uci` | parses/serialises UCI; no DOM |
| Engine | `src/engine/search`, `src/engine/board`, `src/engine/evaluation` | pure, deterministic, no React imports |
| Worker | `src/workers` | boots `UciEngine`, nothing else |

## Why two rule engines?

`chess.js` is excellent at *game* concerns: SAN, PGN, FEN, undo/redo, draw claims, and the exact rules the UI
must display. It is not built for millions of nodes per second.

The engine therefore owns a compact 0x88 `Position` for search. Both agree on FEN, and a differential test
plays random games through both, comparing legal-move sets and FENs after every ply. Moves cross the boundary
in UCI notation (`e2e4`, `e7e8q`); the UI shows SAN from `chess.js`.

## Data flow of one AI move

1. App sees it is the AI's turn and calls `engine.setPosition(fen)` then `engine.search({depth, timeMs})`.
2. `CustomEngineAdapter` posts `setoption`, `position fen …`, `go depth … movetime …`.
3. The worker hands the line to `UciEngine`, which parses the FEN into a `Position` and starts
   `Searcher.search`.
4. The search reports each completed depth as a UCI `info` line; the adapter converts the PV to SAN, flips
   the score to White's view and calls the UI callback (eval bar, analysis panel).
5. `bestmove` resolves the promise; the App parses the UCI move with `GameController.moveUci`, re-renders and
   the clocks switch sides.
6. When the position changes, the analysis worker (a second instance of the same adapter) starts a short
   search for the eval bar.

## Cancellation

A UCI engine searches one position at a time. The adapter keeps a queue:

- a new `search()` cancels the in-flight one with `stop` and waits for its `bestmove` before sending the next
  `position`/`go`;
- the UI's `stop()` rejects the in-flight request and the queue;
- a watchdog terminates and respawns the worker if it stops answering.

The searcher itself cooperates: it checks the deadline every 1024 nodes and yields to the event loop between
iterative-deepening iterations, so `stop` is handled in milliseconds rather than after a full depth.

## Testing strategy

| Risk | Test |
|---|---|
| Move generation bugs | perft on six standard positions |
| Rules drift between chess.js and the engine | random differential playouts |
| Broken make/unmake | FEN and Zobrist recomputation after every move |
| Pruning changes results | alpha-beta vs full-width negamax |
| Protocol regressions | UCI command/response tests |
| UI integration | jsdom render with a fake worker |

CI (lint, type-check, tests, build) and the GitHub Pages deploy workflow are provided in
[`docs/workflows/`](workflows); copy them into `.github/workflows/` to enable them.

## Performance notes

- Position: 0x88 + incremental Zobrist; ~730k perft nodes/s in Node.
- Searcher: ~50–65k nodes/s including evaluation (the evaluation is the dominant cost).
- Two workers (play + analysis) keep the board responsive; each allocates a 2^18-entry transposition table.
