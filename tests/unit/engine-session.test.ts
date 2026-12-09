import { describe, expect, it } from 'vitest';
import { EnginePool } from '../../src/engine/pool';
import { EngineSession } from '../../src/engine/session';
import type { UciTransport } from '../../src/engine/types';

/** Scripted fake engine: answers the handshake and returns a fixed search result. */
function fakeTransport(opts: { failOnLoad?: (onError: (e: Error) => void) => void } = {}): (onError: (e: Error) => void) => UciTransport {
  return (onError) => {
    let cb: (l: string) => void = () => {};
    const say = (l: string) => queueMicrotask(() => cb(l));
    if (opts.failOnLoad) { setTimeout(() => opts.failOnLoad!(onError), 5); return { send() {}, onLine: (c) => { cb = c; }, terminate() {} }; }
    return {
      send(cmd) {
        if (cmd === 'uci') say('uciok');
        else if (cmd === 'isready') say('readyok');
        else if (cmd.startsWith('go')) {
          setTimeout(() => {
            cb('info depth 10 seldepth 12 multipv 1 score cp 25 nodes 100 pv e2e4 e7e5');
            cb('info depth 10 seldepth 12 multipv 2 score cp 10 nodes 100 pv d2d4');
            cb('bestmove e2e4');
          }, 5);
        } else if (cmd === 'stop') { /* fake engine ends its search on its own */ }
      },
      onLine: (c) => { cb = c; },
      terminate() {},
    };
  };
}

describe('engine session & pool', () => {
  it('a worker load failure rejects promptly with a readable message', async () => {
    const pool = new EnginePool(fakeTransport({ failOnLoad: (onError) => onError(new Error('The chess engine failed to load (404).')) }), 1);
    const t0 = Date.now();
    await expect(pool.ready()).rejects.toThrow(/failed to load/);
    expect(Date.now() - t0).toBeLessThan(1000);
  });

  it('runs queued searches one at a time per engine and converts to White POV', async () => {
    const pool = new EnginePool(fakeTransport(), 2);
    const black = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';
    const results = await Promise.all([0, 1, 2, 3, 4].map(() => pool.analyse(black, { depth: 10, multiPv: 2, movetimeMs: 1000 })));
    expect(results).toHaveLength(5);
    expect(results[0]!.lines.map((l) => l.score.cp)).toEqual([-25, -10]); // Black to move: flipped
    pool.terminate();
  });

  it('cancelAll rejects queued work', async () => {
    const pool = new EnginePool(fakeTransport(), 1);
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const ps = [1, 2, 3].map(() => pool.analyse(fen, { depth: 10, multiPv: 1, movetimeMs: 1000 }));
    pool.cancelAll();
    const settled = await Promise.allSettled(ps);
    expect(settled.filter((s) => s.status === 'rejected').length).toBeGreaterThanOrEqual(2);
  });

  it('a session refuses concurrent searches', async () => {
    const s = new EngineSession(fakeTransport()(() => {}));
    const fen = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
    const first = s.analyse(fen, { depth: 10, multiPv: 1, movetimeMs: 1000 });
    await new Promise((r) => setTimeout(r, 1));
    await expect(s.analyse(fen, { depth: 10, multiPv: 1, movetimeMs: 1000 })).rejects.toThrow(/busy/);
    await first;
  });
});
