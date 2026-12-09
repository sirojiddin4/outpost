import { parseBestmove, parseInfo, toWhitePov, type InfoLine } from './uci';
import { ENGINE_ID, type AnalyseOptions, type EngineLine, type PositionEval, type UciTransport } from './types';

export class EngineError extends Error {
  constructor(message: string) { super(message); this.name = 'EngineError'; }
}
export class AbortedError extends Error {
  constructor() { super('Analysis cancelled'); this.name = 'AbortedError'; }
}

interface Job {
  fen: string;
  opts: AnalyseOptions;
  lines: Map<number, InfoLine>;
  nodes: number;
  resolve: (v: PositionEval) => void;
  reject: (e: Error) => void;
  aborted: boolean;
  watchdog: ReturnType<typeof setTimeout> | null;
}

/**
 * One UCI engine instance. Runs one search at a time; callers queue through EnginePool.
 * Works identically over a Web Worker (browser) or the npm engine (Node tests).
 */
export class EngineSession {
  private ready: Promise<void>;
  private waiters: { match: (l: string) => boolean; resolve: () => void }[] = [];
  private job: Job | null = null;
  private multiPv = 1;
  private dead: Error | null = null;
  private rejectInit: (e: Error) => void = () => {};
  name = ENGINE_ID;

  constructor(private readonly transport: UciTransport, private readonly initTimeoutMs = 20_000) {
    transport.onLine((l) => this.handle(l));
    this.ready = this.init();
  }

  private async init() {
    const timer = new Promise<never>((_, rej) =>
      setTimeout(() => rej(new EngineError('The chess engine did not start. Your browser may block WebAssembly.')), this.initTimeoutMs),
    );
    const failed = new Promise<never>((_, rej) => { this.rejectInit = rej; });
    failed.catch(() => {});
    await Promise.race([
      failed,
      (async () => {
        this.transport.send('uci');
        await this.waitFor((l) => l === 'uciok');
        this.transport.send('setoption name Hash value 32');
        this.transport.send('isready');
        await this.waitFor((l) => l === 'readyok');
      })(),
      timer,
    ]);
  }

  whenReady(): Promise<void> { return this.ready; }

  /** Call between games so hash entries from another game cannot leak in. */
  async newGame() {
    await this.ready;
    this.transport.send('ucinewgame');
    this.transport.send('isready');
    await this.waitFor((l) => l === 'readyok');
  }

  private waitFor(match: (l: string) => boolean): Promise<void> {
    return new Promise((resolve) => this.waiters.push({ match, resolve }));
  }

  /** Marks the engine unusable (worker crashed) and fails any pending work. */
  fail(err: Error) {
    this.dead = err;
    this.rejectInit(err);
    if (this.job) { this.clearWatchdog(this.job); this.job.reject(err); this.job = null; }
  }

  private handle(line: string) {
    for (let i = 0; i < this.waiters.length; i++) {
      if (this.waiters[i]!.match(line)) { const [w] = this.waiters.splice(i, 1); w!.resolve(); i--; }
    }
    const job = this.job;
    if (!job) return;
    const info = parseInfo(line);
    if (info) {
      job.nodes = Math.max(job.nodes, info.nodes);
      // Ignore fail-high/low bound lines: their score is not exact.
      if (!info.bound) job.lines.set(info.multipv, info);
      return;
    }
    const best = parseBestmove(line);
    if (best == null) return;
    this.clearWatchdog(job);
    this.job = null;
    if (job.aborted) { job.reject(new AbortedError()); return; }
    const stm = (job.fen.split(' ')[1] ?? 'w') as 'w' | 'b';
    const lines: EngineLine[] = [...job.lines.values()]
      .sort((a, b) => a.multipv - b.multipv)
      .slice(0, job.opts.multiPv)
      .map((l) => ({ rank: l.multipv, uci: l.pv, score: toWhitePov(l.score, stm), depth: l.depth }));
    if (!lines.length) {
      if (best === '(none)') { job.reject(new EngineError('Engine reported no legal move for a non-terminal position')); return; }
      job.reject(new EngineError(`Engine returned no evaluation for ${job.fen}`));
      return;
    }
    job.resolve({
      fen: job.fen,
      depth: lines[0]!.depth,
      targetDepth: job.opts.depth,
      lines,
      nodes: job.nodes,
      engine: this.name,
      verified: false,
      terminal: null,
    });
  }

  private clearWatchdog(job: Job) { if (job.watchdog) clearTimeout(job.watchdog); job.watchdog = null; }

  async analyse(fen: string, opts: AnalyseOptions): Promise<PositionEval> {
    await this.ready;
    if (this.dead) throw this.dead;
    if (this.job) throw new EngineError('EngineSession is busy; queue searches through EnginePool');
    if (opts.multiPv !== this.multiPv) {
      this.transport.send(`setoption name MultiPV value ${opts.multiPv}`);
      this.multiPv = opts.multiPv;
    }
    return new Promise<PositionEval>((resolve, reject) => {
      const job: Job = { fen, opts, lines: new Map(), nodes: 0, resolve, reject, aborted: false, watchdog: null };
      this.job = job;
      this.transport.send(`position fen ${fen}`);
      this.transport.send(`go depth ${opts.depth} movetime ${opts.movetimeMs}`);
      // Watchdog: the engine should honour movetime; if it hangs, stop it, then give up.
      job.watchdog = setTimeout(() => {
        this.transport.send('stop');
        job.watchdog = setTimeout(() => {
          if (this.job === job) { this.job = null; reject(new EngineError('The engine stopped responding.')); }
        }, 5_000);
      }, opts.movetimeMs + 5_000);
    });
  }

  /** Stops the current search; its promise rejects with AbortedError. */
  abort() {
    if (!this.job) return;
    this.job.aborted = true;
    this.transport.send('stop');
  }

  get busy() { return this.job != null; }

  terminate() {
    this.abort();
    this.transport.terminate();
  }
}
