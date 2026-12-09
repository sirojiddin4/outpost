import { AbortedError, EngineSession } from './session';
import type { AnalyseOptions, PositionEval, UciTransport } from './types';

interface Task {
  fen: string;
  opts: AnalyseOptions;
  priority: number;
  seq: number;
  resolve: (v: PositionEval) => void;
  reject: (e: Error) => void;
}

/**
 * A small pool of engine sessions with a priority queue (lower number = sooner).
 * `cancelAll()` empties the queue and aborts running searches.
 */
export class EnginePool {
  private sessions: EngineSession[];
  private queue: Task[] = [];
  private seq = 0;
  private paused = false;
  /** Tracked here, synchronously: EngineSession only marks itself busy after an await. */
  private busy = new Set<EngineSession>();

  constructor(makeTransport: (onError: (e: Error) => void) => UciTransport, size: number) {
    this.sessions = Array.from({ length: Math.max(1, size) }, () => {
      let session: EngineSession;
      const transport = makeTransport((e) => session.fail(e));
      session = new EngineSession(transport);
      return session;
    });
  }

  get size() { return this.sessions.length; }

  async ready() { await Promise.all(this.sessions.map((s) => s.whenReady())); }

  async newGame() { await Promise.all(this.sessions.map((s) => s.newGame())); }

  analyse(fen: string, opts: AnalyseOptions, priority = 0): Promise<PositionEval> {
    return new Promise((resolve, reject) => {
      this.queue.push({ fen, opts, priority, seq: this.seq++, resolve, reject });
      this.queue.sort((a, b) => a.priority - b.priority || a.seq - b.seq);
      this.pump();
    });
  }

  pause() { this.paused = true; }
  resume() { this.paused = false; this.pump(); }

  cancelAll() {
    const q = this.queue;
    this.queue = [];
    for (const t of q) t.reject(new AbortedError());
    for (const s of this.sessions) s.abort();
  }

  private pump() {
    if (this.paused) return;
    for (const s of this.sessions) {
      if (this.busy.has(s) || !this.queue.length) continue;
      const task = this.queue.shift()!;
      this.busy.add(s);
      s.analyse(task.fen, task.opts)
        .then(task.resolve, task.reject)
        .finally(() => { this.busy.delete(s); this.pump(); });
    }
  }

  terminate() {
    this.cancelAll();
    for (const s of this.sessions) s.terminate();
  }
}

export function defaultPoolSize(): number {
  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 2 : 2;
  const mobile = typeof navigator !== 'undefined' && /Mobi|Android/i.test(navigator.userAgent);
  if (mobile) return 1;
  return cores >= 4 ? 2 : 1;
}
