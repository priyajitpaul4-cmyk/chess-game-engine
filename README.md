# ♟️ Chess Game + Engine

A complete browser chess application **and** a real chess engine: an interactive React board whose opponent
is a hand-written engine running in a Web Worker, speaking genuine UCI.

The engine is not a minimax wrapper around `chess.js`. It has its own 0x88 board, make/unmake move
generator, Zobrist hashing, transposition table, null-move pruning, late-move reductions and quiescence
search — all verified with `perft` against the standard reference positions.

**Live demo:** _add your GitHub Pages URL after the first deploy_ (`https://<user>.github.io/chess-game-engine/`).

---

## What is inside

| Layer | Responsibility |
|---|---|
| **React UI** | board, clocks, move list, eval bar, analysis panel, settings |
| **chess.js (`GameController`)** | game rules for the *player*: SAN/PGN, draw claims, undo/redo |
| **Engine adapters** | one `ChessEngine` interface, two implementations (custom UCI worker, optional Stockfish) |
| **UCI front end** (`UciEngine`) | `uci`, `isready`, `position`, `go`, `stop`, `setoption`, `bestmove` |
| **Web Worker** | keeps search off the main thread; text-only UCI boundary |
| **Searcher** | iterative deepening, negamax/alpha-beta, PVS, TT, ordering, null move, LMR, quiescence |
| **Evaluation** | material, tapered piece-square tables, mobility, pawn structure, bishop pair, rooks, king safety |
| **Board** (`Position`) | 0x88 array, make/unmake, attack detection, legal moves, perft, Zobrist key |

```mermaid
flowchart LR
  UI[React UI] --> GC[GameController · chess.js]
  UI --> EA[ChessEngine interface]
  EA --> CA[CustomEngineAdapter]
  EA --> SA[StockfishAdapter · optional]
  CA -- UCI text --> W[Web Worker]
  W --> U[UciEngine]
  U --> S[Searcher]
  S --> P[Position · 0x88 + Zobrist]
  S --> E[Evaluation]
  S --> TT[Transposition table]
  U --> B[Opening book]
  SA -- UCI text --> SF[stockfish.js]
```

## Features

**Game**
- Every rule: castling, en passant, promotion, check/checkmate/stalemate, threefold repetition, fifty-move rule,
  insufficient material.
- Click, drag and keyboard moves; legal-move dots; last-move and check highlight; board flip; undo/redo.
- Human vs Human, play White/Black vs the engine, AI vs AI; five difficulty presets plus depth/time overrides.
- Clocks (1+0 … 30+0) with increment, pause and flag detection.
- Copy/import FEN and PGN; settings persisted in `localStorage`; three themes; move sounds.

**Engine**
- 0x88 board with incremental make/unmake and Zobrist hashing.
- Pseudo-legal generation + legality filter (pins, checks, en passant discovered checks).
- Perft-verified against start position, Kiwipete and positions 3–6 from the Chess Programming Wiki.
- Iterative deepening, principal-variation search, alpha-beta, transposition table with mate-distance correction,
  MVV-LVA / killer / history ordering, check extension, null-move pruning, late-move reductions.
- Quiescence search with stand-pat and full evasions when in check.
- Tapered evaluation (middlegame/endgame) with mobility and pawn-structure terms.
- Real UCI text protocol, so the engine can be driven from the app or any UCI GUI.
- Small opening book keyed by position (transpositions work).

**Analysis**
- Live evaluation bar and continuous analysis while you think (on a separate worker, so it never blocks a move).
- Depth, seldepth, nodes, nps, time, best move and principal variation in the panel.
- **Hint** runs a deeper search and highlights the suggested move on the board.

## Quick start

```bash
npm install       # or: npm ci
npm run dev       # http://localhost:5173
npm test          # 70 tests: perft, search, UCI, rules, UI
npm run build     # type-check + production bundle in dist/
npm run preview
```

Requires Node 18+.

## Engine at a glance

```
position → legal move generation → ordering → negamax + alpha-beta
        → quiescence → evaluation → best move (UCI)
```

| Metric | Result |
|---|---|
| Perft start position | depths 1–4 = 20 / 400 / 8902 / 197281 ✅ |
| Perft start position, depth 5 | 4,865,609 nodes in ~6.7 s (~730k nps) |
| Perft Kiwipete | 48 / 2039 / 97862 ✅ |
| Perft positions 3–6 | all reference values ✅ |
| Search from the opening | depth 8 in ~2 s (≈50–65k nodes/s) |
| Mate scores | `±(100000 − ply)` — faster mates win |

Details: [docs/engine.md](docs/engine.md) · [docs/search.md](docs/search.md) ·
[docs/evaluation.md](docs/evaluation.md) · [docs/uci.md](docs/uci.md) · [docs/architecture.md](docs/architecture.md).

### UCI example

The worker is a small UCI engine. The app itself only sends these lines:

```text
uci
setoption name OwnBook value true
position fen rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1
go depth 8 movetime 1200
...
info depth 8 seldepth 18 score cp 24 nodes 61386 nps 30500 hashfull 12 time 2013 pv g1f3 b8c6 b1c3 g8f6
bestmove g1f3
```

`UciEngine` is plain TypeScript with no DOM dependency, so the whole protocol is unit-tested in Node.

## Project structure

```text
src/
  app/App.tsx                 application shell and orchestration
  components/                 board, clocks, moves, analysis, eval bar, dialogs
  game/                       GameController (chess.js), settings and presets
  adapters/                   ChessEngine, CustomEngineAdapter (UCI client), StockfishAdapter
  workers/chessEngine.worker  worker bootstrap: messages → UciEngine
  engine/
    board/                    types, Position (0x88 + make/unmake + perft), Zobrist
    search/                   Search, TranspositionTable
    evaluation/               tapered evaluation
    opening/                  opening book
    uci/                      UCI protocol front end
  hooks/ utils/ styles/
tests/
  chess/                      rules, FEN/PGN, controller
  engine/                     perft, position/hash, evaluation, alpha-beta, search, TT, UCI
  ui/                         jsdom smoke tests for the React app
docs/                         architecture, engine, search, evaluation, UCI, roadmap
```

## Testing

```bash
npm test
```

- **Perft** — six reference positions, including castling/promotion/en-passant edge cases.
- **Differential check against chess.js** — random playouts compare legal-move sets and FENs every ply.
- **Hashing** — the incremental Zobrist key is compared with a full recomputation after every move.
- **Alpha-beta correctness** — pruned search must return the same score as full-width negamax on a quiet position.
- **UCI** — handshake, position parsing, mate scores, stop, book moves and error reporting.
- **UI** — renders, click-to-move, undo, settings and an AI reply, driven by a fake worker.

## Deployment

`base: './'` means the build works from any sub-path. Vercel/Netlify: build `npm run build`, output `dist`.

GitHub Pages + CI: ready-made workflow files live in [`docs/workflows/`](docs/workflows). Copy them to
`.github/workflows/` and enable **Settings → Pages → GitHub Actions**. They lint, test and build, then publish
`dist/`. (They are kept outside `.github/` because pushing workflow files requires a GitHub token with the
`workflow` permission.)

Optional Stockfish: drop a single-file build at `public/stockfish/stockfish.js`, then choose
**Settings → Engine → Stockfish**. Without the file the app simply reports that the engine could not load.

## Screenshots

**Desktop — game, clocks and live analysis**

![Chess game desktop](screenshots/desktop.png)

**Analysis and hint** — eval bar, PV, and the engine's suggestion highlighted on the board

![Analysis panel with hint](screenshots/analysis.png)

**Settings**

![Settings dialog](screenshots/settings.png)

**Mobile** — single column, board first, touch friendly

<img src="screenshots/mobile.png" alt="Mobile layout" width="360" />

All four images are captured from the running app; see [screenshots/README.md](screenshots/README.md).

## Known limitations

- Unicode piece glyphs rather than a drawn SVG set.
- Single-threaded search; no Syzygy tablebases or NNUE.
- The clock does not roll back increments on undo (the move list and position do roll back).
- Stockfish mode requires a user-supplied engine file; it is not bundled.

## Roadmap

**Done:** 0x88 board · make/unmake · perft · Zobrist · tapered evaluation with mobility · alpha-beta + PVS ·
TT · null move · LMR · quiescence · iterative deepening · UCI · opening book · analysis UI · eval bar · hints.

**Next:** SEE-based capture pruning, aspiration windows, killer/history tuning, better time management,
null-window verification tests, SVG pieces, saved games and cloud analysis.

See [docs/development-roadmap.md](docs/development-roadmap.md).

## Credits

Built following the classic resources: [chess.js](https://github.com/jhlywa/chess.js),
the [Chess Programming Wiki](https://www.chessprogramming.org/Main_Page), and the perft test positions from
the CPW. Stockfish is optional and credited to the Stockfish project.

## License

MIT
