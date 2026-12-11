export interface Settings {
  theme: 'classic' | 'green' | 'slate';
  coordinates: boolean;
  hints: boolean;
  lastMove: boolean;
  sound: boolean;
  animations: boolean;
  engine: 'custom' | 'stockfish';
  level: string;
  depth: number;
  timeMs: number; // 0 = use the difficulty preset
  /** Analyse the position continuously, including while it is the human's turn. */
  analysis: boolean;
}

export const LEVELS: Record<string, { depth: number; timeMs: number; label: string }> = {
  Beginner: { depth: 2, timeMs: 250, label: 'Beginner · depth 2' },
  Easy: { depth: 4, timeMs: 600, label: 'Easy · depth 4' },
  Medium: { depth: 6, timeMs: 1200, label: 'Medium · depth 6' },
  Hard: { depth: 10, timeMs: 2500, label: 'Hard · depth 10' },
  Expert: { depth: 64, timeMs: 5000, label: 'Expert · 5s/move' },
};

export const CLOCKS: Record<string, { baseMs: number; incMs: number } | null> = {
  Off: null,
  '1+0': { baseMs: 60e3, incMs: 0 },
  '3+2': { baseMs: 180e3, incMs: 2e3 },
  '5+0': { baseMs: 300e3, incMs: 0 },
  '10+5': { baseMs: 600e3, incMs: 5e3 },
  '15+10': { baseMs: 900e3, incMs: 10e3 },
  '30+0': { baseMs: 1800e3, incMs: 0 },
};

export const DEFAULTS: Settings = {
  theme: 'classic',
  coordinates: true,
  hints: true,
  lastMove: true,
  sound: true,
  animations: true,
  engine: 'custom',
  level: 'Medium',
  depth: 0,
  timeMs: 0,
  analysis: true,
};

const KEY = 'chess-engine:settings';

export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return DEFAULTS;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage unavailable (private mode): settings just won't persist */
  }
}

/** Resolve a difficulty preset, allowing the manual overrides from settings. */
export function resolveLimits(settings: Settings): { depth: number; timeMs: number } {
  const preset = LEVELS[settings.level] ?? LEVELS.Medium;
  return {
    depth: settings.depth || preset.depth,
    timeMs: settings.timeMs || preset.timeMs,
  };
}
