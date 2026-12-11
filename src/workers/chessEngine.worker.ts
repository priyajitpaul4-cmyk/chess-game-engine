/// <reference lib="webworker" />
import { bookMoveUci } from '../engine/opening/OpeningBook';
import { UciEngine } from '../engine/uci/UciEngine';

/**
 * The engine lives off the main thread. This file is deliberately tiny:
 * it turns worker messages into UCI command strings and streams the
 * engine's UCI replies back. All protocol logic is tested in UciEngine.
 */
const engine = new UciEngine((line) => (self as unknown as Worker).postMessage(line), {
  name: 'Arena Chess Engine 1.1',
  book: bookMoveUci,
});

self.onmessage = (event: MessageEvent) => {
  void engine.handle(String(event.data));
};
