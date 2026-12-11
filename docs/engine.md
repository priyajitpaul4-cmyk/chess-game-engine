# Engine

The engine lives in `src/engine` and has no React, DOM or `chess.js` dependency (the opening book is the one
exception, because it parses SAN lines). It is deterministic given a position, depth and time budget.

## Board representation

`src/engine/board/Position.ts`

- **0x88 board**: a 128-entry `Int8Array`; a square is on the board when `(sq & 0x88) === 0`.
  File = `sq & 7`, rank = `sq >> 4`. Off-board detection is a single AND, so edge cases need no bounds
  branches in the move generator.
- **Pieces** are `type | (colour << 3)`: white 1–6, black 9–14, empty 0. Bishop on a light square is
  `(file + rank) & 1`.
- **State**: side to move, castling bitmask, en-passant square, half-move clock, full-move number,
  king squares, piece count, Zobrist key halves and a stack of undo records.
- **Moves** are packed into 32-bit integers (`from | to << 7 | promo << 14 | flags << 18`) for the TT,
  killers and the PV table. Flags cover captures, en passant, castling, double pushes and promotions.

### Make / unmake

`makePacked` updates the board, king square, castling rights (a per-square mask clears the right when a king
or rook moves or is captured), en-passant square, clocks and the Zobrist key *incrementally*, then pushes an
undo record. `unmakeMove` restores all of it. Perft asserts that the FEN is byte-identical after unwinding.

En passant is only set when an enemy pawn is actually adjacent to the pushed pawn; the key therefore does not
change in positions where no capture is possible.

### Legal move generation

Pseudo-legal generation handles pins indirectly: each candidate is made, the mover's king is tested with
`isAttacked`, and the move is undone if the king is left in check. This is simple, correct by construction, and
fast enough at ~700k perft nodes/second. Castling checks emptiness, rook presence, and that the king does not
start, pass through or land on an attacked square.

### Perft

`src/engine/board/Position.ts` + `tests/engine/perft.test.ts`

| Position | Depth 1 | 2 | 3 | 4 | 5 |
|---|---|---|---|---|---|
| Start | 20 | 400 | 8902 | 197281 | 4,865,609 |
| Kiwipete `r3k2r/p1ppqpb1/…` | 48 | 2039 | 97862 | — | — |
| Position 3 `8/2p5/…` | 14 | 191 | 2812 | 43238 | — |
| Position 4 `r3k2r/Pppp1ppp/…` | 6 | 264 | 9467 | — | — |
| Position 5 `rnbq1k1r/…` | 44 | 1486 | 62379 | — | — |
| Position 6 `r4rk1/…` | 46 | 2079 | 89890 | — | — |

All values match the Chess Programming Wiki.

## Zobrist hashing

`src/engine/board/zobrist.ts`

Every (piece, square), side to move, castling-rights state and en-passant square has a pair of random
32-bit keys from a deterministic xorshift32 generator. The 64-bit key is two int32 halves. The transposition
table indexes with the low half and verifies the high half, so collisions are practically impossible in a
session. A test compares the incremental key with a full recomputation after every move.

## Transposition table

`src/engine/search/TranspositionTable.ts`

- Fixed-size typed arrays (2^18 slots by default), `depth = -1` marks empty.
- Stores depth, score, move and bound (`EXACT`/`LOWER`/`UPPER`).
- Mate scores are stored relative to the node, not the root (`score + ply` on store, `score - ply` on probe).
- Entries from a deeper search are not overwritten by shallower ones.
- Reports `hashfull` in permille for the `info` line.

## Evaluation

See [evaluation.md](evaluation.md). Values are centipawns from the side to move.

## Opening book

`src/engine/opening/OpeningBook.ts` — seven mainline openings stored as SAN, indexed by the first four FEN
fields so transpositions reach the same entry. The engine picks a random legal candidate when `OwnBook` is on.

## Feature status

| Feature | Status |
|---|---|
| 0x88 board, make/unmake, incremental Zobrist | ✅ |
| Castling, en passant, promotion, pinned pieces | ✅ |
| Perft verification (six positions) | ✅ |
| Negamax, alpha-beta, PVS, iterative deepening | ✅ |
| Transposition table with mate correction | ✅ |
| MVV-LVA, promotions, killers, history ordering | ✅ |
| Quiescence with stand-pat and check evasions | ✅ |
| Check extension | ✅ |
| Null-move pruning | ✅ (disabled with `Searcher({ nullMove: false })`) |
| Late-move reductions | ✅ (disabled with `Searcher({ lateMoveReductions: false })`) |
| Tapered evaluation + mobility | ✅ |
| UCI text protocol | ✅ |
| Opening book | ✅ (small) |
| SEE pruning, aspiration windows, time-management refinements | ❌ roadmap |
| Multi-threading, NNUE, tablebases | ❌ out of scope |

## Using the engine without the UI

```ts
import { Searcher } from './src/engine/search/Search';

const searcher = new Searcher();
const result = await searcher.search('r1bqkbnr/… w KQkq - 2 3', { depth: 10, timeMs: 2000 });
console.log(result.bestMove, result.score, result.pv);
```

`searchSync` is the same search without the yield between depths, which is convenient in tests.
`Searcher({ nullMove: false, lateMoveReductions: false })` produces a plain alpha-beta reference used by the
pruning tests.
