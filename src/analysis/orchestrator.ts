/**
 * Runs the two analysis passes (ARCHITECTURE.md §4):
 *   pass 1 — every main-line position at the chosen depth, MultiPV 3;
 *   pass 2 — critical positions re-searched deeper (candidate brilliant/great, losses ≥ 0.10,
 *            appearing/disappearing mates, and a capped "mate hunt" in clearly winning positions).
 * Every engine result is cached by (position, depth, MultiPV, engine), so cancel/refresh/resume
 * continue from where analysis stopped.
 */
import { Chess } from 'chess.js';
import type { EnginePool } from '../engine/pool';
import { AbortedError } from '../engine/session';
import { ENGINE_ID, type AnalyseOptions, type PositionEval } from '../engine/types';
import type { Color, ParsedGame } from '../pgn/types';
import type { OpeningInfo, OpeningMap } from '../openings/book';
import type { PositionCache } from '../storage/db';
import { buildReview, type Review } from './review';
import { expectedScore } from './scores';

export type DepthPreset = 'quick' | 'balanced' | 'deep';

export const DEPTH_SETTINGS: Record<DepthPreset, { depth: number; movetimeMs: number; verifyDepth: number; verifyMovetimeMs: number }> = {
  quick: { depth: 12, movetimeMs: 2_000, verifyDepth: 18, verifyMovetimeMs: 4_000 },
  balanced: { depth: 16, movetimeMs: 5_000, verifyDepth: 22, verifyMovetimeMs: 10_000 },
  deep: { depth: 20, movetimeMs: 10_000, verifyDepth: 24, verifyMovetimeMs: 20_000 },
};

const MATE_HUNT_LIMIT = 12;

export interface AnalysisProgress {
  stage: 'pass1' | 'pass2' | 'done' | 'cancelled' | 'error';
  /** Which pass the run is in (kept when it is cancelled or fails). */
  pass: 1 | 2;
  /** Positions finished in the current stage. */
  done: number;
  total: number;
  /** Pass-1 evaluations so far, by position index (0 = start). */
  evals: (PositionEval | null)[];
  /** Positions served from the cache in this run. */
  cached: number;
  error?: string;
}

export interface AnalysisJob {
  game: ParsedGame;
  openings: OpeningMap | null;
  opening: OpeningInfo | null;
  preset: DepthPreset;
  /** Reader's colour, for coach wording. */
  pov?: Color | null;
}

export function cacheKey(fen: string, depth: number, multiPv: number): string {
  // Ignore the full-move counter: it does not affect the search.
  const f = fen.split(' ').slice(0, 5).join(' ');
  return `${f}|d${depth}|pv${multiPv}|${ENGINE_ID}`;
}

/** Positions with no legal moves are scored by the rules, not the engine. */
export function terminalEval(fen: string, depth: number): PositionEval | null {
  const g = new Chess(fen);
  if (g.isCheckmate()) {
    const mated = g.turn() === 'w' ? 'white' : 'black';
    return { fen, depth, targetDepth: depth, lines: [{ rank: 1, uci: [], score: { cp: null, mate: 0, mated }, depth }], nodes: 0, engine: 'rules', verified: true, terminal: 'checkmate' };
  }
  if (g.isStalemate()) {
    return { fen, depth, targetDepth: depth, lines: [{ rank: 1, uci: [], score: { cp: 0, mate: null }, depth }], nodes: 0, engine: 'rules', verified: true, terminal: 'stalemate' };
  }
  return null;
}

export class AnalysisRun {
  private cancelled = false;
  private progress: AnalysisProgress;
  readonly positions: string[];

  constructor(
    private readonly pool: EnginePool,
    private readonly cache: PositionCache,
    private readonly job: AnalysisJob,
    private readonly onProgress: (p: AnalysisProgress) => void = () => {},
  ) {
    this.positions = [job.game.startFen, ...job.game.plies.map((p) => p.fenAfter)];
    this.progress = { stage: 'pass1', pass: 1, done: 0, total: this.positions.length, evals: this.positions.map(() => null), cached: 0 };
  }

  pause() { this.pool.pause(); }
  resume() { this.pool.resume(); }
  cancel() {
    this.cancelled = true;
    this.pool.cancelAll();
    this.pool.resume();
    this.emit({ stage: 'cancelled' });
  }

  private emit(patch: Partial<AnalysisProgress>) {
    this.progress = { ...this.progress, ...patch };
    this.onProgress(this.progress);
  }

  private async evaluate(fen: string, opts: AnalyseOptions, priority: number, verified: boolean): Promise<{ ev: PositionEval; fromCache: boolean }> {
    const terminal = terminalEval(fen, opts.depth);
    if (terminal) return { ev: terminal, fromCache: true };
    const legal = new Chess(fen).moves().length;
    const multiPv = Math.min(opts.multiPv, legal);
    const key = cacheKey(fen, opts.depth, multiPv);
    const hit = await this.cache.get(key);
    if (hit) return { ev: { ...hit, verified: hit.verified || verified }, fromCache: true };
    const ev = await this.pool.analyse(fen, { ...opts, multiPv }, priority);
    const stored = { ...ev, verified };
    await this.cache.put(key, stored);
    return { ev: stored, fromCache: false };
  }

  async run(): Promise<Review> {
    const s = DEPTH_SETTINGS[this.job.preset];
    try {
      await this.pool.ready();
      await this.pool.newGame();

      // ---- pass 1
      const evals: PositionEval[] = new Array(this.positions.length);
      let done = 0, cached = 0;
      await Promise.all(
        this.positions.map(async (fen, i) => {
          const { ev, fromCache } = await this.evaluate(fen, { depth: s.depth, multiPv: 3, movetimeMs: s.movetimeMs }, i, false);
          evals[i] = ev;
          done++;
          if (fromCache) cached++;
          const list = this.progress.evals.slice();
          list[i] = ev;
          this.emit({ done, cached, evals: list });
        }),
      );
      if (this.cancelled) throw new AbortedError();

      const pass1 = buildReview(this.job.game, evals, { openings: this.job.openings, opening: this.job.opening, pov: this.job.pov });

      // ---- pass 2: choose positions to verify
      const verifyIdx = new Set<number>();
      const hunt: { idx: number; e: number }[] = [];
      for (const m of pass1.moves) {
        const iBefore = m.ply - 1;
        const mateChanged = (m.mateBefore != null) !== (m.mateAfter != null);
        if (m.needsVerification || m.winningChanceLoss >= 0.1 || mateChanged) {
          verifyIdx.add(iBefore);
          if (!m.playedContinuation.length || !evals[iBefore]!.lines.some((l) => l.uci[0] === m.playedMoveUci)) verifyIdx.add(m.ply);
        } else if (m.mateBefore == null && m.expectedBefore >= 0.85 && m.expectedBefore < 1) {
          hunt.push({ idx: iBefore, e: m.expectedBefore });
        }
      }
      hunt.sort((a, b) => a.e - b.e).slice(0, MATE_HUNT_LIMIT).forEach((h) => verifyIdx.add(h.idx));
      const targets = [...verifyIdx].filter((i) => i < this.positions.length && !evals[i]!.terminal).sort((a, b) => a - b);

      this.emit({ stage: 'pass2', pass: 2, done: 0, total: targets.length });
      let vdone = 0;
      const pass1Loss = new Map(pass1.moves.map((m) => [m.ply, m.winningChanceLoss]));
      await Promise.all(
        targets.map(async (i) => {
          const { ev } = await this.evaluate(this.positions[i]!, { depth: s.verifyDepth, multiPv: 3, movetimeMs: s.verifyMovetimeMs }, i, true);
          evals[i] = ev;
          this.emit({ done: ++vdone });
        }),
      );
      if (this.cancelled) throw new AbortedError();

      const review = buildReview(this.job.game, evals, { openings: this.job.openings, opening: this.job.opening, pass1Loss, pov: this.job.pov });
      this.emit({ stage: 'done', done: targets.length, evals: evals.slice() });
      return review;
    } catch (e) {
      if (e instanceof AbortedError || this.cancelled) {
        this.emit({ stage: 'cancelled' });
        throw new AbortedError();
      }
      this.emit({ stage: 'error', error: (e as Error).message });
      throw e;
    }
  }
}

/** Mover-POV expected score of the best line at a position (helper for UIs). */
export function expectedAt(ev: PositionEval, pov: 'white' | 'black') {
  return expectedScore(ev.lines[0]!.score, pov);
}
