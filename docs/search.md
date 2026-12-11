# Search

`src/engine/search/Search.ts`

## Iterative deepening

Depths 1, 2, 3 … up to the requested limit. Each completed iteration replaces the previous result, so a time
cut-off always leaves a usable best move. Between iterations the search yields to the event loop
(`setTimeout(0)`), which is what lets the worker process `stop` and `isready` while thinking.

Time is checked every 1024 nodes. If the deadline passes mid-iteration, the partial result is discarded and
the last completed depth is returned. A search that is stopped before depth 1 still returns a legal move.

## Negamax and alpha-beta

One scoring function is used for both sides: the score of a node is the maximum of the negated child scores.
Alpha-beta cuts a branch when it cannot change the result. The test suite compares pruned scores with a
full-width reference implementation (`tests/engine/alphaBeta.test.ts`).

Principal-variation search: the first move gets a full window; later moves are probed with a null window and
re-searched only if they improve alpha.

## Move ordering

1. Transposition-table move
2. En passant / captures, ordered by **MVV-LVA**
3. Promotions
4. Killer moves (two per ply, from beta cutoffs)
5. History heuristic (depth² per quiet cutoff, per piece type and target square)

Ordering is a small insertion sort; move lists are short and almost sorted after the first iteration.

## Extensions and pruning

- **Check extension** — a node where the side to move is in check gets one extra ply.
- **Null-move pruning** — at depth ≥ 3, not in check and with non-pawn material, give the opponent a free move
  and search with a null window at reduced depth. If it still fails high, cut. Disabled in pawn endings
  (zugzwang) and after another null move.
- **Late-move reductions** — quiet, late, non-checking moves in non-check positions are searched one or two
  plies shallower first, then re-searched if they beat alpha.

## Quiescence

At depth 0 only captures, en passant and promotions are searched, with **stand-pat**: the side to move may keep
the static evaluation instead of playing a bad capture, which removes most horizon effects. When in check,
*all* evasions are searched instead of standing pat; if there are none it is mate.

## Scores

- Material is in centipawns.
- Mate is `MATE - ply` (`MATE = 100000`), so a mate in 1 scores higher than a mate in 3. Sign is from the side
  to move.
- Draws (stalemate, threefold repetition, fifty-move rule, insufficient material) score 0.
- The transposition table stores mate scores relative to the node and converts them back with the current ply.

## Tests

`tests/engine/search.test.ts` covers tactics (back-rank mate, scholar's mate, hanging queen, promotion),
mate signs, iterative-deepening progress, time limits, terminal positions, TT reuse and the opening book.
`tests/engine/transposition.test.ts` checks table occupancy, score stability and clearing.

## UCI mapping

The UCI front end converts scores for `info`:

```text
score cp 24          →  +0.24 for the side to move
score mate 3         →  mate in 3 moves for the side to move
```

The UI adapter flips the sign to White's point of view for display.
