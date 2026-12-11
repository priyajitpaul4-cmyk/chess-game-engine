import { memo, useState } from 'react';
import type { Color, Move, PieceSymbol, Square } from 'chess.js';

const GLYPH: Record<string, string> = {
  wk: '♔', wq: '♕', wr: '♖', wb: '♗', wn: '♘', wp: '♙',
  bk: '♚', bq: '♛', br: '♜', bb: '♝', bn: '♞', bp: '♟',
};
export const glyph = (color: string, type: PieceSymbol) => GLYPH[color + type];

export interface Hint {
  from: Square;
  to: Square;
  san: string;
}

interface Props {
  board: ReturnType<import('chess.js').Chess['board']>;
  turn: Color;
  flipped: boolean;
  lastMove?: Move;
  checkSquare: Square | null;
  disabled: boolean;
  className?: string;
  hint?: Hint | null;
  legalFrom: (sq: Square) => Move[];
  onMove: (from: Square, to: Square) => void;
}

export const ChessBoard = memo(function ChessBoard(p: Props) {
  const [sel, setSel] = useState<Square | null>(null);
  const [targets, setTargets] = useState<Move[]>([]);

  const select = (sq: Square | null) => {
    setSel(sq);
    setTargets(sq ? p.legalFrom(sq) : []);
  };

  const click = (sq: Square, hasOwn: boolean) => {
    if (p.disabled) return;
    if (sel && targets.some((move) => move.to === sq)) {
      p.onMove(sel, sq);
      select(null);
    } else if (hasOwn) {
      select(sq === sel ? null : sq);
    } else {
      select(null);
    }
  };

  const rows = p.flipped ? [...p.board].reverse() : p.board;

  return (
    <div className={`board ${p.className ?? ''}`} role="grid" aria-label="Chess board">
      {rows.map((row, rowIndex) =>
        (p.flipped ? [...row].reverse() : row).map((piece, columnIndex) => {
          const file = p.flipped ? 7 - columnIndex : columnIndex;
          const rank = p.flipped ? rowIndex : 7 - rowIndex;
          const square = ('abcdefgh'[file] + (rank + 1)) as Square;
          const target = targets.find((move) => move.to === square);
          const own = !!piece && piece.color === p.turn;
          const isHint = p.hint && (p.hint.from === square || p.hint.to === square);
          const classes = [
            'sq',
            (file + rank) % 2 ? 'light' : 'dark',
            sel === square && 'sel',
            p.lastMove && (p.lastMove.from === square || p.lastMove.to === square) && 'last',
            p.checkSquare === square && 'check',
            isHint && 'hint-square',
            isHint && p.hint?.from === square && 'hint-from',
          ]
            .filter(Boolean)
            .join(' ');

          return (
            <div
              key={square}
              className={classes}
              role="gridcell"
              tabIndex={0}
              aria-label={`${square}${piece ? ' ' + piece.color + piece.type : ''}`}
              aria-selected={sel === square}
              onClick={() => click(square, own)}
              onKeyDown={(event) => (event.key === 'Enter' || event.key === ' ') && click(square, own)}
              onDragOver={(event) => event.preventDefault()}
              onDrop={(event) => {
                const from = event.dataTransfer.getData('text') as Square;
                if (from && p.legalFrom(from).some((move) => move.to === square)) {
                  p.onMove(from, square);
                  select(null);
                }
              }}
            >
              {columnIndex === 0 && <span className="coord r">{rank + 1}</span>}
              {rowIndex === 7 && <span className="coord f">{'abcdefgh'[file]}</span>}
              {target && <span className={target.captured ? 'hint cap' : 'hint'} />}
              {piece && (
                <span
                  className={`piece ${piece.color}`}
                  draggable={!p.disabled && own}
                  onDragStart={(event) => {
                    event.dataTransfer.setData('text', square);
                    select(square);
                  }}
                >
                  {glyph(piece.color, piece.type)}
                </span>
              )}
            </div>
          );
        }),
      )}
    </div>
  );
});
