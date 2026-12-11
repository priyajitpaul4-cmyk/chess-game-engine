import type { SearchInfo } from '../../adapters/EngineAdapter';

const MATE_BOUNDARY = 99000;

export function isMateScore(score: number): boolean {
  return Math.abs(score) > MATE_BOUNDARY;
}

/** `+1.24`, `-0.31`, `#3`, `-#2` from White's point of view. */
export function formatScore(cp: number): string {
  if (isMateScore(cp)) {
    const plies = 100000 - Math.abs(cp);
    const moves = Math.max(1, Math.ceil(plies / 2));
    return `${cp > 0 ? '#' : '-#'}${moves}`;
  }
  return `${cp >= 0 ? '+' : ''}${(cp / 100).toFixed(2)}`;
}

export function AnalysisPanel({
  info,
  thinking,
  analysing,
  engine,
}: {
  info: (SearchInfo & { bestMove?: string | null }) | null;
  thinking: boolean;
  analysing: boolean;
  engine: string;
}) {
  const status = thinking ? 'AI thinking…' : analysing ? 'Analysing…' : 'Idle';

  return (
    <section className="panel analysis" aria-label="Engine analysis">
      <div className="panel-head">
        <h2>Analysis</h2>
        <span className={'pill' + (thinking || analysing ? ' live' : '')}>{status}</span>
      </div>
      <p className="muted">{engine}</p>
      {info ? (
        <>
          <div className="eval-readout">
            <strong>{formatScore(info.score)}</strong>
            <span>{isMateScore(info.score) ? 'forced mate' : 'evaluation'}</span>
          </div>
          <dl>
            <dt>Depth</dt>
            <dd>
              {info.depth}
              {info.seldepth ? ` / ${info.seldepth}` : ''}
            </dd>
            <dt>Nodes</dt>
            <dd>{info.nodes.toLocaleString()}</dd>
            <dt>Speed</dt>
            <dd>{info.nps ? `${Math.round(info.nps / 1000)}k n/s` : '—'}</dd>
            <dt>Time</dt>
            <dd>{(info.timeMs / 1000).toFixed(2)}s</dd>
            {info.bestMove && (
              <>
                <dt>Best</dt>
                <dd>{info.pv[0] ?? info.bestMove}</dd>
              </>
            )}
          </dl>
          {info.pv.length > 0 && (
            <p className="pv" aria-label="Principal variation">
              {info.pv.map((move, index) => (
                <span key={`${move}-${index}`}>
                  {index % 2 === 0 && <b>{Math.floor(index / 2) + 1}.</b>} {move}{' '}
                </span>
              ))}
            </p>
          )}
        </>
      ) : (
        <p className="muted">No analysis yet — make a move or press Hint.</p>
      )}
    </section>
  );
}
