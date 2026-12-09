import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { classifyMove, CLASSIFICATIONS, type ClassifyInput } from '../../src/analysis/classify';
import { buildReview } from '../../src/analysis/review';
import type { EngineScore, PositionEval } from '../../src/engine/types';
import { parsePgn } from '../../src/pgn/parsePgn';
import { Chess } from 'chess.js';

const cp = (v: number): EngineScore => ({ cp: v, mate: null });
const mate = (m: number): EngineScore => ({ cp: null, mate: m });

const base = (o: Partial<ClassifyInput>): ClassifyInput => ({
  mover: 'white',
  legalMoveCount: 30,
  inBook: false,
  bestScore: cp(30),
  playedScore: cp(30),
  secondScore: cp(20),
  playedIsBest: false,
  expectedBeforeOpponentMove: 0.53,
  opponentPrevLoss: 0,
  isSacrifice: false,
  isRecapture: false,
  verified: false,
  ...o,
});

describe('classifier branches (first match wins)', () => {
  const cases: [string, Partial<ClassifyInput>, string][] = [
    ['forced: single legal move, even if it loses', { legalMoveCount: 1, playedScore: cp(-900) }, 'forced'],
    ['book: in book and loss < 0.05', { inBook: true, playedScore: cp(10) }, 'book'],
    ['book protection lapses when the engine strongly dislikes it', { inBook: true, playedScore: cp(-150) }, 'mistake'],
    ['best: the engine move', { playedIsBest: true }, 'best'],
    ['best: equal score to the top move', { playedScore: cp(30) }, 'best'],
    ['excellent: tiny loss', { playedScore: cp(15) }, 'excellent'],
    ['good', { playedScore: cp(-10) }, 'good'],
    ['inaccuracy', { playedScore: cp(-60) }, 'inaccuracy'],
    ['mistake', { playedScore: cp(-120) }, 'mistake'],
    ['blunder', { playedScore: cp(-400) }, 'blunder'],
    ['blunder: allows a forced mate', { bestScore: cp(500), playedScore: mate(-4) }, 'blunder'],
    ['brilliant: verified sound sacrifice', { playedIsBest: true, isSacrifice: true, bestScore: cp(150), verified: true }, 'brilliant'],
    ['brilliant needs verification → falls back to best', { playedIsBest: true, isSacrifice: true, bestScore: cp(150) }, 'best'],
    ['no brilliant when already completely winning', { playedIsBest: true, isSacrifice: true, bestScore: cp(900), secondScore: cp(850), verified: true }, 'best'],
    ['no brilliant when the sacrifice leaves you worse', { playedIsBest: true, isSacrifice: true, bestScore: cp(-150), verified: true }, 'best'],
    ['no brilliant for an unsound sacrifice', { isSacrifice: true, bestScore: cp(150), playedScore: cp(-200), verified: true }, 'blunder'],
    ['no brilliant for a recapture', { playedIsBest: true, isSacrifice: true, isRecapture: true, bestScore: cp(150), verified: true }, 'best'],
    ['great: only move that keeps the advantage', { playedIsBest: true, bestScore: cp(250), secondScore: cp(-50), verified: true }, 'great'],
    ['great needs verification', { playedIsBest: true, bestScore: cp(250), secondScore: cp(-50) }, 'best'],
    ['not great when the alternatives are similar', { playedIsBest: true, bestScore: cp(250), secondScore: cp(200), verified: true }, 'best'],
    ['not great for an obvious recapture', { playedIsBest: true, isRecapture: true, bestScore: cp(250), secondScore: cp(-50), verified: true }, 'best'],
    ['miss: did not punish the opponent’s blunder', { bestScore: cp(400), playedScore: cp(80), expectedBeforeOpponentMove: 0.5, opponentPrevLoss: 0.3 }, 'miss'],
    ['miss: missed mate in 2, still winning', { bestScore: mate(2), playedScore: cp(500), opponentPrevLoss: 0 }, 'miss'],
    ['missed mate but completely winning anyway → not a miss (loss < 0.10)', { bestScore: mate(2), playedScore: cp(900) }, 'good'],
    ['missing a punishment AND throwing the game is a blunder', { bestScore: cp(400), playedScore: cp(-600), expectedBeforeOpponentMove: 0.5, opponentPrevLoss: 0.3 }, 'blunder'],
    ['mate-to-mate slower: excellent', { bestScore: mate(2), playedScore: mate(3) }, 'excellent'],
    ['mate-to-mate much slower: good', { bestScore: mate(2), playedScore: mate(7) }, 'good'],
    ['being mated: longest resistance is best', { bestScore: mate(-6), playedScore: mate(-6) }, 'best'],
    ['being mated: allows mate sooner → never a blunder', { bestScore: mate(-6), playedScore: mate(-2) }, 'good'],
    ['already lost: further losses are compressed', { bestScore: cp(-900), playedScore: cp(-1500) }, 'excellent'],
    ['already lost: allowing mate is not a blunder', { bestScore: cp(-950), playedScore: mate(-5) }, 'good'],
    ['still a blunder to allow mate from a playable position', { bestScore: cp(-300), playedScore: mate(-5) }, 'blunder'],
    ['already-won guard caps mistakes at inaccuracy', { bestScore: cp(1500), playedScore: cp(950) }, 'excellent'],
    ['guard does not hide a result-changing blunder', { bestScore: cp(900), playedScore: cp(0) }, 'blunder'],
  ];
  for (const [name, input, expected] of cases) {
    it(name, () => {
      const r = classifyMove(base(input));
      expect(r.classification, r.reasons.join(' | ')).toBe(expected);
    });
  }

  it('works from Black’s point of view (White-POV scores are flipped)', () => {
    expect(classifyMove(base({ mover: 'black', bestScore: cp(-30), playedScore: cp(400) })).classification).toBe('blunder');
    expect(classifyMove(base({ mover: 'black', bestScore: mate(-2), playedScore: mate(-2), playedIsBest: true })).classification).toBe('best');
  });
});

describe('review invariants with synthetic engine data', () => {
  const game = parsePgn(readFileSync(join(__dirname, '..', 'fixtures', 'sample-scandinavian-time.pgn'), 'utf8'));
  // Deterministic pseudo-evaluations: legal best moves taken from chess.js, scores from a hash of the FEN.
  const evals: PositionEval[] = [game.startFen, ...game.plies.map((p) => p.fenAfter)].map((fen, i) => {
    const moves = new Chess(fen).moves({ verbose: true });
    const h = [...fen].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const lines = moves.slice(0, 3).map((m, r) => ({
      rank: r + 1, uci: [m.from + m.to + (m.promotion ?? '')], score: cp(((h % 600) - 300) - r * 40), depth: 12,
    }));
    return { fen, depth: 12, targetDepth: 12, lines: lines.length ? lines : [{ rank: 1, uci: [], score: cp(0), depth: 12 }], nodes: 1, engine: 'test', verified: false, terminal: null, i } as PositionEval;
  });
  const review = buildReview(game, evals, { openings: null, opening: null });

  it('every move gets exactly one class and totals equal moves played', () => {
    for (const side of ['white', 'black'] as const) {
      const s = review.summary[side];
      expect(s.moves).toBe(42);
      expect(CLASSIFICATIONS.reduce((a, c) => a + s.counts[c], 0)).toBe(42);
    }
  });

  it('every suggested move is legal and SAN is derived from the engine UCI', () => {
    for (const m of review.moves) {
      const g = new Chess(m.fenBefore);
      expect(g.move(m.bestMove).lan).toBe(m.bestMoveUci);
      expect(m.bestVariation[0]).toBe(m.bestMove);
    }
  });

  it('accuracy values are within 0..100 and the final evaluation is kept separate from the result', () => {
    expect(review.moves.every((m) => m.accuracy >= 0 && m.accuracy <= 100)).toBe(true);
    expect(review.summary.finalEvaluation).toEqual(evals.at(-1)!.lines[0]!.score);
    expect(game.meta.result).toBe('0-1');
  });
});
