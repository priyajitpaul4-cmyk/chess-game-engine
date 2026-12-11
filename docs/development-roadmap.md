# Roadmap

## Done

- 0x88 board with incremental make/unmake and Zobrist hashing
- Pseudo-legal generator + legality filter; castling, en passant, promotion
- Perft verified on six reference positions (start position to depth 5)
- Tapered evaluation: material, generated piece-square tables, mobility, pawn structure, bishop pair,
  rook files, king shield
- Negamax, alpha-beta, principal-variation search, iterative deepening, check extension
- Transposition table with mate-distance correction and bound types
- Move ordering: TT move, MVV-LVA, promotions, killers, history
- Quiescence with stand-pat and full check evasions
- Null-move pruning and late-move reductions (individually switchable for tests)
- Real UCI text protocol, tested in Node
- Web Worker, request queue/cancellation, watchdog
- Opening book keyed by position
- React UI: board (click/drag/keyboard), clocks, move list, eval bar, continuous analysis, hints, themes,
  settings persistence, result overlay
- Tests: rules, perft, hashing, evaluation, alpha-beta, search, TT, UCI, UI
- CI and GitHub Pages deployment workflows

## Next

1. **Search strength**: SEE for capture pruning, aspiration windows, better killer/history aging, tuned time
   management (soft/hard limits, stability detection).
2. **Evaluation**: king-danger map, outposts, rook on seventh, passed-pawn king distance, tempo tuning.
3. **Performance**: piece lists or bitboards, lazy evaluation, avoiding the full pawn scan per node.
4. **UI**: SVG piece set, clickable move list to review positions, PGN download, saved games, opening names.
5. **Analysis**: multi-PV, move classification (blunder/inaccuracy), accuracy score per player.
6. **Stockfish**: bundle a build or load it from a CDN with a checksum.

## Ideas that are explicitly out of scope

Multi-threading (SharedArrayBuffer + cross-origin isolation), NNUE inference in the browser, Syzygy tablebases,
online multiplayer.
