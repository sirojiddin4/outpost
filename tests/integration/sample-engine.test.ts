/**
 * Runs the real engine over the sample game (Quick preset) and checks invariants.
 * Nothing about the results is hard-coded: the test only asserts properties that must hold for
 * any correct analysis, and writes the numbers to tests/output/ for inspection.
 */
import { describe, expect, it } from 'vitest';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Chess } from 'chess.js';
import { parsePgn } from '../../src/pgn/parsePgn';
import { EnginePool } from '../../src/engine/pool';
import { AnalysisRun, type AnalysisProgress } from '../../src/analysis/orchestrator';
import { memoryPositionCache } from '../../src/storage/db';
import { identifyOpening, loadOpenings } from '../../src/openings/book';
import { CLASSIFICATIONS } from '../../src/analysis/classify';
import { formatScore } from '../../src/analysis/scores';
import { createNodeTransport } from './nodeTransport';
import type { Review } from '../../src/analysis/review';
import type { PositionEval } from '../../src/engine/types';
import { auditReview } from '../../src/coach/audit';

const pgn = readFileSync(join(__dirname, '..', 'fixtures', 'sample-scandinavian-time.pgn'), 'utf8');

describe('sample game with the real engine (Quick)', () => {
  let review: Review;
  const progress: AnalysisProgress[] = [];
  const cache = memoryPositionCache();

  it('analyses every position and both passes complete', async () => {
    const game = parsePgn(pgn);
    const openings = await loadOpenings();
    const opening = identifyOpening(openings, game.plies.map((p) => p.fenAfter));
    const pool = new EnginePool(() => createNodeTransport(), 1);
    const t0 = Date.now();
    let evals: (PositionEval | null)[] = [];
    review = await new AnalysisRun(pool, cache, { game, openings, opening, preset: 'quick', pov: 'black' }, (p) => { evals = p.evals; progress.push({ ...p, evals: [] }); }).run();
    pool.terminate();
    const secs = (Date.now() - t0) / 1000;

    expect(review.moves).toHaveLength(84);
    expect(progress.at(-1)!.stage).toBe('done');
    expect(progress.filter((p) => p.stage === 'pass1').at(-1)!.done).toBe(85);

    // Record the real engine output so coach tests can rebuild this review without the engine.
    expect(evals.every(Boolean)).toBe(true);
    writeFileSync(join(__dirname, '..', 'fixtures', 'sample-evals.quick.json'), JSON.stringify(evals));
    mkdirSync(join(__dirname, '..', 'output'), { recursive: true });
    const rows = review.moves.map((m) =>
      `${String(m.moveNumber).padStart(2)}${m.player === 'white' ? '.  ' : '...'} ${m.playedMove.padEnd(7)} ${m.classification.padEnd(10)} best ${m.bestMove.padEnd(7)} ` +
      `${formatScore(m.scoreBefore).padStart(6)} → ${formatScore(m.scoreAfter).padStart(6)}  loss ${m.winningChanceLoss.toFixed(3)}  acc ${m.accuracy.toFixed(0).padStart(3)}  ` +
      `d${m.analysisDepth}${m.verified ? '✓' : ' '} ${m.confidence} ${m.phase}`,
    );
    const s = review.summary;
    const sum = (c: 'white' | 'black') =>
      `${s[c].name}: accuracy ${s[c].accuracy?.toFixed(1)}, ACPL ${s[c].acpl?.toFixed(0)}, ` +
      CLASSIFICATIONS.filter((k) => s[c].counts[k]).map((k) => `${k} ${s[c].counts[k]}`).join(', ') +
      ` | phases ${JSON.stringify(Object.fromEntries(Object.entries(s[c].phaseAccuracy).map(([k, v]) => [k, v == null ? null : +v.toFixed(1)])))}`;
    writeFileSync(
      join(__dirname, '..', 'output', 'sample-quick.txt'),
      [`time ${secs.toFixed(1)}s, opening ${opening?.eco} ${opening?.name}`, sum('white'), sum('black'),
        `turning points ${s.turningPoints.join(',')}`, `final eval ${formatScore(s.finalEvaluation!)} (result ${game.meta.result}, ${game.meta.resultDescription})`, '', ...rows].join('\n'),
    );
  }, 600_000);

  it('every coach sentence is backed by a legal evidence line', () => {
    expect(auditReview(review.moves)).toEqual([]);
  });

  it('class totals equal moves played for both players', () => {
    for (const c of ['white', 'black'] as const) {
      const s = review.summary[c];
      expect(s.moves).toBe(42);
      expect(CLASSIFICATIONS.reduce((a, k) => a + s.counts[k], 0)).toBe(42);
      expect(s.accuracy).not.toBeNull();
      expect(s.accuracy!).toBeGreaterThanOrEqual(0);
      expect(s.accuracy!).toBeLessThanOrEqual(100);
    }
  });

  it('every best move and every engine variation is legal', () => {
    for (const m of review.moves) {
      const g = new Chess(m.fenBefore);
      expect(g.move(m.bestMove).lan).toBe(m.bestMoveUci);
      for (const line of [m.bestVariation, ...m.alternativeVariations]) {
        const b = new Chess(m.fenBefore);
        for (const san of line) b.move(san); // throws if illegal
      }
    }
  });

  it('all evaluations come from the engine at the requested depth (or are verified deeper)', () => {
    for (const m of review.moves) {
      expect(m.analysisDepth).toBeGreaterThanOrEqual(m.verified ? 12 : 1);
      expect(m.scoreBefore.cp != null || m.scoreBefore.mate != null).toBe(true);
    }
    expect(review.moves.some((m) => m.verified)).toBe(true);
  });

  it('opening moves are book, and Brilliant/Great only appear after verification', () => {
    expect(review.moves[0]!.classification).toBe('book');
    expect(review.moves[1]!.classification).toBe('book');
    for (const m of review.moves) {
      if (m.classification === 'brilliant' || m.classification === 'great') expect(m.verified).toBe(true);
    }
  });

  it('the real result stays a Black win on time regardless of the final evaluation', () => {
    const game = parsePgn(pgn);
    expect(game.meta.result).toBe('0-1');
    expect(game.meta.terminationKind).toBe('time');
    expect(review.summary.finalEvaluation).not.toBeNull();
  });

  it('a second run is served from the cache (resume after refresh)', async () => {
    const game = parsePgn(pgn);
    const pool = new EnginePool(() => createNodeTransport(), 1);
    let cachedCount = 0;
    const again = await new AnalysisRun(pool, cache, { game, openings: null, opening: null, preset: 'quick' }, (p) => {
      if (p.stage === 'pass1') cachedCount = p.cached;
    }).run();
    pool.terminate();
    expect(cachedCount).toBe(85);
    expect(again.moves.map((m) => m.bestMoveUci)).toEqual(review.moves.map((m) => m.bestMoveUci));
  }, 120_000);
});
