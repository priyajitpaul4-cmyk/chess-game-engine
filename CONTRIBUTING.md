# Contributing

1. Fork, branch, then `npm install`.
2. Keep the layers separate: **UI → GameController / engine adapter → UCI → worker → search/board/evaluation**.
   Engine code must not import React or the DOM; the UI must not import engine internals.
3. Any engine or rule change needs a test:
   - move generation → perft or the differential chess.js test,
   - search/evaluation → a tactic or a score comparison,
   - protocol → a `UciEngine` test,
   - UI → a jsdom test.
4. Before opening a PR run:

   ```bash
   npm run lint
   npm run typecheck
   npm test
   npm run build
   ```

5. Keep the docs in `docs/` accurate: if you add a search feature, update `docs/search.md` and the feature
   table in `docs/engine.md`.
6. Open a PR using the template and describe the behaviour change and the tests that cover it.

## Engine conventions

- Positions, moves and scores are plain numbers; no classes per piece.
- A `Move` is packed into 32 bits in hot paths (`packMove` / `unpackMove`).
- Scores are centipawns from the side to move; mate is `±(100000 − ply)`.
- `Searcher` must remain deterministic for a given depth. Time-based cutoffs are the only non-determinism.
- Do not weaken tests to make a search change pass — compare against a reference search instead.
