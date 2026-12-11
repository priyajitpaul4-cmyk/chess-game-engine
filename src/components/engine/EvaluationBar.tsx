/**
 * Vertical advantage bar: White's share grows upwards (or downwards when
 * the board is flipped). The mapping is a logistic curve, so a two-pawn
 * edge already moves the bar and a large edge approaches the end without
 * ever reaching it.
 */
export function EvaluationBar({ score, flipped }: { score: number | null; flipped: boolean }) {
  const mate = score !== null && Math.abs(score) > 99000;
  const cp = score ?? 0;
  const whiteShare = mate
    ? cp > 0
      ? 0.97
      : 0.03
    : 1 / (1 + Math.exp(-cp / 420));
  const clamped = Math.min(0.97, Math.max(0.03, whiteShare));
  const blackShare = 1 - clamped;

  return (
    <div
      className="eval-bar"
      role="meter"
      aria-label="Evaluation bar"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clamped * 100)}
      style={{ flexDirection: flipped ? 'column-reverse' : 'column' }}
    >
      <div className="eval-black" style={{ height: `${blackShare * 100}%` }} />
      <div className="eval-white" style={{ height: `${clamped * 100}%` }} />
      <span className="eval-label">{score === null ? '0.00' : formatEval(score)}</span>
    </div>
  );
}

function formatEval(score: number): string {
  if (Math.abs(score) > 99000) {
    const moves = Math.max(1, Math.ceil((100000 - Math.abs(score)) / 2));
    return `${score > 0 ? '+' : '-'}M${moves}`;
  }
  return `${score > 0 ? '+' : ''}${(score / 100).toFixed(1)}`;
}
