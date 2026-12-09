import type { UciTransport } from './types';

/** Loads the single-threaded Stockfish build as a classic Web Worker (no SharedArrayBuffer needed). */
export function createWorkerTransport(onError: (e: Error) => void): UciTransport {
  const url = `${import.meta.env.BASE_URL}engine/stockfish-19-lite-single.js`;
  const worker = new Worker(url);
  let listener: ((l: string) => void) | null = null;
  worker.onmessage = (ev: MessageEvent) => {
    const data = typeof ev.data === 'string' ? ev.data : String(ev.data);
    for (const line of data.split('\n')) if (line) listener?.(line);
  };
  worker.onerror = (ev) => {
    ev.preventDefault();
    onError(new Error(`The chess engine failed to load (${ev.message || 'worker error'}).`));
  };
  return {
    send: (cmd) => worker.postMessage(cmd),
    onLine: (cb) => { listener = cb; },
    terminate: () => worker.terminate(),
  };
}
