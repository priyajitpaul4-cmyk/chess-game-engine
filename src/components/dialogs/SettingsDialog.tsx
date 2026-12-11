import { useEffect } from 'react';
import type { Settings } from '../../game/GameSettings';
import { LEVELS } from '../../game/GameSettings';

type Props = {
  s: Settings;
  patch: (p: Partial<Settings>) => void;
  onClose: () => void;
  onReset: () => void;
};

export function SettingsDialog({ s, patch, onClose, onReset }: Props) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const toggle = (key: 'coordinates' | 'hints' | 'lastMove' | 'sound' | 'animations' | 'analysis', label: string) => (
    <label className="row check-row" key={key}>
      <input type="checkbox" checked={s[key]} onChange={(event) => patch({ [key]: event.target.checked })} />
      {label}
    </label>
  );

  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Settings" onClick={onClose}>
      <div className="card settings" onClick={(event) => event.stopPropagation()}>
        <div className="panel-head settings-head">
          <h2>Settings</h2>
          <button className="ghost" onClick={onClose} aria-label="Close settings">
            ✕
          </button>
        </div>

        <div className="settings-body">
        <label>
          Board theme
          <select value={s.theme} onChange={(event) => patch({ theme: event.target.value as Settings['theme'] })}>
            <option value="classic">Classic</option>
            <option value="green">Green</option>
            <option value="slate">Slate</option>
          </select>
        </label>

        <label>
          Engine
          <select value={s.engine} onChange={(event) => patch({ engine: event.target.value as Settings['engine'] })}>
            <option value="custom">Built-in engine (UCI worker)</option>
            <option value="stockfish">Stockfish (needs public/stockfish/stockfish.js)</option>
          </select>
        </label>

        <label>
          Difficulty
          <select value={s.level} onChange={(event) => patch({ level: event.target.value })}>
            {Object.entries(LEVELS).map(([name, level]) => (
              <option key={name} value={name}>
                {level.label}
              </option>
            ))}
          </select>
        </label>

        <div className="grid-2">
          <label>
            Depth override (0 = preset)
            <input
              type="number"
              min={0}
              max={64}
              value={s.depth}
              onChange={(event) => patch({ depth: Math.max(0, Number(event.target.value) || 0) })}
            />
          </label>
          <label>
            Time override, ms (0 = preset)
            <input
              type="number"
              min={0}
              step={100}
              value={s.timeMs}
              onChange={(event) => patch({ timeMs: Math.max(0, Number(event.target.value) || 0) })}
            />
          </label>
        </div>

        <h3>Board</h3>
        <div className="toggle-grid">
          {toggle('coordinates', 'Coordinates')}
          {toggle('hints', 'Legal-move hints')}
          {toggle('lastMove', 'Last-move highlight')}
          {toggle('animations', 'Animations')}
          {toggle('sound', 'Sound')}
          {toggle('analysis', 'Live analysis')}
        </div>

        <p className="muted small">
          Stockfish is optional: drop a single-file build at <code>public/stockfish/stockfish.js</code>. Everything else runs
          from the built-in engine.
        </p>
        </div>

        <div className="row dialog-actions">
          <button onClick={onReset}>Reset to defaults</button>
          <button className="primary" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
