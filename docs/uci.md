# UCI

The built-in engine speaks **real UCI text**, handled by
[`src/engine/uci/UciEngine.ts`](../src/engine/uci/UciEngine.ts). The worker
([`src/workers/chessEngine.worker.ts`](../src/workers/chessEngine.worker.ts)) is only a message-to-string
bridge, which means the protocol is fully unit-tested in Node (`tests/engine/uci.test.ts`).

## Commands understood

| Command | Behaviour |
|---|---|
| `uci` | `id name`, `id author`, `option name OwnBook type check default false`, `uciok` |
| `isready` | `readyok` (always available, even while a search is yielding) |
| `ucinewgame` | clears the transposition table and resets to the start position |
| `setoption name OwnBook value true/false` | enables the opening book |
| `position startpos [moves …]` | set up the initial position |
| `position fen <6 fields> [moves …]` | set up any legal position |
| `go depth D movetime T` | search with both limits; a depth of 64 means "until time" |
| `go wtime W btime B [winc I] [binc J]` | allots roughly `remaining/30 + 0.8·increment`, capped at 80 % of the clock |
| `go infinite` | searches until `stop` |
| `stop` | aborts after the current node/time check; a `bestmove` is always emitted |
| `d` / `eval` | debug: prints the FEN / an info string |
| `quit` | stops the search |

Replies are standard UCI:

```text
info depth 7 seldepth 17 score cp 18 nodes 118340 nps 59200 hashfull 9 time 1999 pv e2e4 e7e5 g1f3
bestmove e2e4
```

`score mate N` is in moves (not plies); the adapter converts it to the internal centipawn scale and flips it
to White's point of view.

## App ↔ worker

`CustomEngineAdapter` is a UCI client. It keeps one search in flight and queues the rest, cancelling the
current search with `stop` when a new one arrives. This lets the UI stop live analysis, start the AI's move and
request a hint without racing the worker. A watchdog restarts the worker if no answer arrives within the time
limit + 10 s.

`position`/`go` are always sent explicitly before a search, so the engine never depends on implicit state.

## Stockfish

`StockfishAdapter` speaks the same protocol to a user-supplied Stockfish.js build. Put a single-file build at
`public/stockfish/stockfish.js` and select **Settings → Engine → Stockfish**. It parses `info … pv …` and
`bestmove`, converts UCI scores and mate distances, and supports `stop`. Without the file, the app reports that
the engine failed to load and the built-in engine remains available.

Because Stockfish is external, the analysis panel always uses the built-in engine; the play engine is the one
selected in settings.
