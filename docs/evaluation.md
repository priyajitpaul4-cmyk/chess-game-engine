# Evaluation

`src/engine/evaluation/Evaluation.ts`

Static evaluation in centipawns, always from the side to move's point of view, with a small tempo bonus.

## Material

| Piece | Value |
|---|---|
| Pawn | 100 |
| Knight | 320 |
| Bishop | 330 |
| Rook | 500 |
| Queen | 900 |
| King | — |

## Piece-square tables

Tables are **generated**, not typed in: `pieceSquare(type, file, rank, endgame)` builds one 64-entry table per
piece type for the middlegame and one for the endgame when the module loads. `rank` is relative to the piece's
own back rank, so Black uses the same table mirrored. This keeps the two halves of the board symmetric by
construction (there is a test for it).

Highlights:
- Pawns gain with advancement and on central files.
- Knights and bishops are pulled towards the centre; minors on their home rank get a small development bonus.
- Rooks like the seventh rank and central files.
- The queen prefers the centre modestly.
- The king stays home and towards the castled files in the middlegame, and centralises in the endgame.

Middlegame and endgame values are blended by `endgameWeight`, computed from the total non-pawn material
(from 0 at 6400 cp down to full endgame at 1200 cp).

## Mobility

Knights, bishops, rooks and queens count the squares they attack (empty squares plus enemy-occupied squares,
stopping at the first blocker). Weights: knight/bishop ×3, rook ×2, queen ×1.

## Pawn structure

- **Doubled** pawn: −12 per extra pawn on the file.
- **Isolated** pawn (no friendly pawn on either adjacent file): −10.
- **Passed** pawn (no enemy pawn ahead on its or adjacent files): `[0, 5, 10, 20, 35, 60, 100, 0]` by
  relative rank.

## Other terms

- **Bishop pair**: +30.
- **Rooks**: +20 on an open file, +10 on a half-open file.
- **King safety** (middlegame only): +8 per friendly pawn on the two ranks ahead of the king, files k−1…k+1.
- **Development**: +8 for knights and bishops off their home rank.
- **Tempo**: +10 for the side to move.

## Tests

`tests/engine/evaluation.test.ts` verifies:

- the starting position scores exactly the tempo bonus,
- mirror symmetry (colours swapped, board flipped, side to move swapped),
- extra material and side-to-move perspective,
- doubled/isolated/passed pawns,
- bishop pair,
- centralised vs cornered knight,
- a shielded king beating an exposed king.

## Known simplifications

Mobility is computed by ray-walking rather than a bitboard attack table, and there is no king-attack map or
piece-safety term. SEE-based capture ordering and a proper king-danger model are on the roadmap.
