# Changelog

## 1.1.0 — engine rewrite

**Engine**

- New 0x88 board representation with incremental make/unmake (`Position`).
- Hand-written legal move generator: castling, en passant, promotions, pins and discovered checks.
- Perft verified on start position (to depth 5), Kiwipete and positions 3–6.
- Zobrist hashing (two 32-bit halves) and a typed-array transposition table with mate-distance correction.
- Search rewritten on the new board: iterative deepening, negamax/alpha-beta, PVS, TT, MVV-LVA, killers,
  history, check extension, null-move pruning, late-move reductions, quiescence with check evasions.
- Evaluation rewritten: generated middlegame/endgame piece-square tables, mobility, pawn structure,
  bishop pair, rook files, king shield, tempo.
- Real UCI text protocol (`UciEngine`), unit-tested without a Worker; `position … moves`, `go depth/movetime`,
  `go wtime/btime`, `setoption name OwnBook`, `stop`, `d`.
- Opening book now returns UCI moves and is keyed by position (transpositions work).
- Engine tests: perft, hash/FEN round-trips, differential playouts against chess.js, alpha-beta correctness,
  tactics, mate scoring, time limits, UCI.

**UI**

- Evaluation bar beside the board and a richer analysis panel (depth/seldepth, nodes, nps, time, PV).
- Live analysis while it is your turn, on its own worker.
- Hint button that highlights the engine's suggestion.
- Result overlay, improved layout, themes and responsive styling.
- UI smoke tests (jsdom) with a fake worker, covering click-to-move, AI replies, undo and settings.

**Housekeeping**

- Real UCI command queue in the adapter with cancellation and a watchdog.
- Updated documentation (architecture, engine, search, evaluation, UCI, roadmap).
- `jsdom` + Testing Library added for UI tests; package version bumped to 1.1.0.

## 1.0.0

- Board UI: click/drag/keyboard moves, legal-move hints, last-move and check highlight, promotion dialog, flip.
- Rules via chess.js: castling, en passant, promotion, check/mate/stalemate, threefold, 50-move, insufficient
  material; undo/redo; FEN/PGN import and export.
- First engine version in a Web Worker (chess.js move generation, negamax, alpha-beta, quiescence, TT).
- Modes, difficulty levels, clocks with increment, persisted settings, themes, sound.
- Tests, lint config, CI and GitHub Pages deploy workflows.
