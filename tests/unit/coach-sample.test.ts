/**
 * Coach over the sample game, using engine evaluations recorded by tests/integration/sample-engine.test.ts
 * (real Stockfish output, re-recorded whenever that test runs). No engine needed here.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parsePgn } from '../../src/pgn/parsePgn';
import { identifyOpening, loadOpenings } from '../../src/openings/book';
import { buildReview } from '../../src/analysis/review';
import { auditReview } from '../../src/coach/audit';
import { numberedLine } from '../../src/coach/compose';
import type { PositionEval } from '../../src/engine/types';

const dir = join(__dirname, '..');
const evalsPath = join(dir, 'fixtures', 'sample-evals.quick.json');

describe.runIf(existsSync(evalsPath))('coach on the sample game (recorded engine output)', async () => {
  const game = parsePgn(readFileSync(join(dir, 'fixtures', 'sample-scandinavian-time.pgn'), 'utf8'));
  const evals = JSON.parse(readFileSync(evalsPath, 'utf8')) as PositionEval[];
  const openings = await loadOpenings();
  const opening = identifyOpening(openings, game.plies.map((p) => p.fenAfter));
  const review = buildReview(game, evals, { openings, opening, pov: 'black' });

  it('explains development, threats and alternatives from the board', () => {
    expect(review.moves[0]!.explanation).toContain('bishop on f1');
    expect(review.moves[4]!.explanation).toContain('develops the knight and attacks the queen on d5');
    expect(review.moves[9]!.explanation).toContain('develops the knight');
    expect(review.moves[9]!.improvementSuggestion).toContain('attacks the queen on d1');
    for (const move of review.moves) {
      expect(move.coach.sentences).toHaveLength(1);
      expect(move.explanation).not.toMatch(/undefined|engine’s main line|known opening move/);
    }
  });

  it('keeps the same board evidence when reviewing as White', () => {
    const white = buildReview(game, evals, { openings, opening, pov: 'white' });
    expect(auditReview(white.moves)).toEqual([]);
    expect(white.moves[9]!.explanation).toBe(review.moves[9]!.explanation);
  });

  it('every sentence naming a move or square is backed by a fact with a legal evidence line', () => {
    expect(auditReview(review.moves)).toEqual([]);
  });

  it('every illustration replays legally and opens on a real step', () => {
    for (const m of review.moves) {
      for (const il of m.coach.illustrations) {
        expect(il.steps[0]!.fen).toBe(m.fenBefore);
        expect(() => numberedLine(m.fenBefore, il.steps.slice(1).map((s) => s.uci!))).not.toThrow();
        expect(il.focus).toBeGreaterThanOrEqual(0);
        expect(il.focus).toBeLessThan(il.steps.length);
      }
    }
  });

  it('non-book, non-forced moves always get an explanation and an inaccuracy or worse always gets a better move', () => {
    for (const m of review.moves) {
      if (m.classification === 'book' || m.classification === 'forced') continue;
      expect(m.explanation.length, `${m.ply} ${m.playedMove}`).toBeGreaterThan(20);
      if (['inaccuracy', 'mistake', 'blunder', 'miss'].includes(m.classification)) expect(m.improvementSuggestion).toMatch(/\d+(\.|…)/);
    }
  });

  it('writes the coach text for inspection', () => {
    mkdirSync(join(dir, 'output'), { recursive: true });
    const out = review.moves.map((m) =>
      `${m.moveNumber}${m.player === 'white' ? '.' : '…'}${m.playedMove} [${m.classification}] {${m.tacticalThemes.join(',')}}\n  ${m.explanation}\n  → ${m.learningPoint}`);
    writeFileSync(join(dir, 'output', 'sample-coach.txt'), out.join('\n'));
  });
});
