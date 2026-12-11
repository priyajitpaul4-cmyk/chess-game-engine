// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Chess } from 'chess.js';
import { App } from '../../src/app/App';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/**
 * Minimal stand-in for the engine worker. It speaks just enough UCI for the
 * adapter and always answers with the first legal move, which is enough to
 * exercise the whole UI → adapter → worker → engine → move pipeline.
 */
class FakeWorker {
  static instances: FakeWorker[] = [];
  onmessage: ((event: MessageEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  private fen = START_FEN;

  constructor() {
    FakeWorker.instances.push(this);
  }

  postMessage(raw: unknown): void {
    const line = String(raw);
    if (line === 'uci') {
      this.emit('id name Fake Engine');
      this.emit('uciok');
    } else if (line === 'isready') {
      this.emit('readyok');
    } else if (line.startsWith('position fen ')) {
      this.fen = line.slice('position fen '.length);
    } else if (line.startsWith('go ')) {
      const chess = new Chess(this.fen);
      const moves = chess.moves({ verbose: true });
      if (moves.length === 0) {
        this.emitDelayed('bestmove 0000');
        return;
      }
      const move = moves[0];
      const uci = move.from + move.to + (move.promotion ?? '');
      this.emitDelayed(`info depth 2 seldepth 3 score cp 12 nodes 200 nps 2000 time 120 pv ${uci}`);
      this.emitDelayed(`bestmove ${uci}`);
    }
  }

  terminate(): void {
    /* no resources to free */
  }

  private emit(line: string): void {
    this.onmessage?.({ data: line } as MessageEvent);
  }

  private emitDelayed(line: string): void {
    setTimeout(() => this.emit(line), 0);
  }
}

const square = (name: string) => screen.getByRole('gridcell', { name: new RegExp(`^${name}( |$)`) });

beforeEach(() => {
  FakeWorker.instances = [];
  vi.stubGlobal('Worker', FakeWorker);
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('app', () => {
  it('renders an interactive board and a status line', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getAllByRole('gridcell')).toHaveLength(64));
    expect(screen.getByText(/White to move/)).toBeTruthy();
    expect(screen.getByRole('button', { name: /New game/i })).toBeTruthy();
  });

  it('plays a legal move by clicking and updates the history', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getAllByRole('gridcell')).toHaveLength(64));

    // Switch to human vs human so the AI does not answer.
    const mode = screen.getByRole('combobox', { name: /Mode/i });
    fireEvent.change(mode, { target: { value: 'hvh' } });

    fireEvent.click(square('e2'));
    await waitFor(() => expect(document.querySelectorAll('.hint').length).toBeGreaterThan(0));
    fireEvent.click(square('e4'));

    await waitFor(() => expect(square('e4').getAttribute('aria-label')).toBe('e4 wp'));
    expect(square('e2').getAttribute('aria-label')).toBe('e2');
    expect(screen.getByRole('list', { name: /Move history/i }).textContent).toContain('e4');
    expect(screen.getByText(/Black to move/)).toBeTruthy();
  });

  it('lets the AI reply in AI vs AI mode', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getAllByRole('gridcell')).toHaveLength(64));
    const mode = screen.getByRole('combobox', { name: /Mode/i });
    fireEvent.change(mode, { target: { value: 'aivai' } });

    await waitFor(() => expect(screen.getByRole('list', { name: /Move history/i }).textContent).toMatch(/[a-h]/), {
      timeout: 3000,
    });
    expect(FakeWorker.instances.length).toBeGreaterThanOrEqual(2);
    fireEvent.change(mode, { target: { value: 'hvh' } });
  });

  it('undoes moves and can open the settings dialog', async () => {
    render(<App />);
    await waitFor(() => expect(screen.getAllByRole('gridcell')).toHaveLength(64));

    const mode = screen.getByRole('combobox', { name: /Mode/i });
    fireEvent.change(mode, { target: { value: 'hvh' } });
    fireEvent.click(square('d2'));
    fireEvent.click(square('d4'));
    await waitFor(() => expect(screen.getByRole('list', { name: /Move history/i }).textContent).toContain('d4'));

    fireEvent.click(screen.getByRole('button', { name: /Undo/i }));
    await waitFor(() => expect(screen.getByRole('list', { name: /Move history/i }).textContent).not.toContain('d4'));

    fireEvent.click(screen.getByRole('button', { name: /Open settings/i }));
    await waitFor(() => expect(screen.getByRole('dialog', { name: /Settings/i })).toBeTruthy());
    fireEvent.click(screen.getByRole('button', { name: /Done/i }));
    await waitFor(() => expect(screen.queryByRole('dialog', { name: /Settings/i })).toBeNull());
  });
});
