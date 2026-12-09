/**
 * Outpost move classifier (see ARCHITECTURE.md §6). This is a documented approximation inspired by
 * publicly described expected-points bands; it is NOT Chess.com's proprietary algorithm.
 *
 * Rules are evaluated in a fixed order and the first match wins, so classes are mutually exclusive.
 */
import type { EngineScore } from '../engine/types';
import type { Color } from '../pgn/types';
import { band, expectedScore, mateFor } from './scores';

export const CLASSIFIER_VERSION = 'outpost-cls-1.0.0';

export type MoveClassification =
  | 'brilliant' | 'great' | 'best' | 'excellent' | 'good' | 'book' | 'forced'
  | 'inaccuracy' | 'mistake' | 'miss' | 'blunder';

export const CLASSIFICATIONS: MoveClassification[] = [
  'brilliant', 'great', 'best', 'excellent', 'good', 'book', 'forced', 'inaccuracy', 'mistake', 'miss', 'blunder',
];

export const THRESHOLDS = {
  best: 0.002,
  excellent: 0.02,
  good: 0.05,
  inaccuracy: 0.1,
  mistake: 0.2,
  bookMaxLoss: 0.05,
  brilliantMaxLoss: 0.01,
  brilliantMinAfter: 0.45,
  brilliantMaxBefore: 0.9,
  greatOnlyMoveGap: 0.15,
  greatSwingGap: 0.1,
  missOpponentLoss: 0.1,
  missRecoverShare: 0.7,
  missOwnLoss: 0.1,
  missedMateMaxMoves: 5,
  decidedLow: 0.04,
  decidedHigh: 0.96,
} as const;

export interface ClassifyInput {
  mover: Color;
  legalMoveCount: number;
  /** Position after the move is in the book AND all of the mover's earlier moves were book. */
  inBook: boolean;
  /** White-POV scores. */
  bestScore: EngineScore;
  playedScore: EngineScore;
  secondScore: EngineScore | null;
  playedIsBest: boolean;
  /** Mover's expected score before the opponent's previous move (null on the first move of each side). */
  expectedBeforeOpponentMove: number | null;
  /** Expected-score loss the opponent's previous move caused (their own POV), null if none. */
  opponentPrevLoss: number | null;
  /** Mover gave up ≥ 2 pawn units of material that the engine line does not win back (see sacrifice.ts). */
  isSacrifice: boolean;
  /** The move recaptures on the square where the opponent just captured. */
  isRecapture: boolean;
  /** The position was re-searched in the verification pass. */
  verified: boolean;
}

export interface ClassifyResult {
  classification: MoveClassification;
  /** Expected scores from the mover's POV. */
  expectedBest: number;
  expectedPlayed: number;
  loss: number;
  secondGap: number | null;
  /** True when this move would become Brilliant/Great if verified (used to schedule pass 2). */
  needsVerification: boolean;
  reasons: string[];
}

export function classifyMove(i: ClassifyInput): ClassifyResult {
  const T = THRESHOLDS;
  const eb = expectedScore(i.bestScore, i.mover);
  const ep = i.playedIsBest ? eb : expectedScore(i.playedScore, i.mover);
  const loss = Math.max(0, eb - ep);
  const es = i.secondScore ? expectedScore(i.secondScore, i.mover) : null;
  const gap2 = es == null ? null : Math.max(0, eb - es);
  const reasons = [`E best=${eb.toFixed(3)} played=${ep.toFixed(3)} loss=${loss.toFixed(3)}${gap2 != null ? ` gap2=${gap2.toFixed(3)}` : ''}`];
  let needsVerification = false;
  const done = (c: MoveClassification, why: string): ClassifyResult => {
    reasons.push(why);
    return { classification: c, expectedBest: eb, expectedPlayed: ep, loss, secondGap: gap2, needsVerification, reasons };
  };

  // 1. Forced
  if (i.legalMoveCount === 1) return done('forced', 'only legal move');

  // 2. Book
  if (i.inBook && loss < T.bookMaxLoss) return done('book', 'position is in the opening book');

  const nearBest = i.playedIsBest || loss <= T.brilliantMaxLoss;
  const mateBest = mateFor(i.bestScore, i.mover);
  const matePlayed = i.playedIsBest ? mateBest : mateFor(i.playedScore, i.mover);

  // 3. Brilliant
  if (nearBest && i.isSacrifice && ep >= T.brilliantMinAfter && eb <= T.brilliantMaxBefore && !i.isRecapture) {
    needsVerification = true;
    if (i.verified) return done('brilliant', 'verified sound sacrifice that is (near) best');
    reasons.push('brilliant candidate, awaiting verification');
  }

  // 4. Great: the only good move, or a (near) best move that swings the outcome band.
  if (nearBest && !i.isRecapture && gap2 != null && es != null) {
    const onlyMove = gap2 >= T.greatOnlyMoveGap && band(es) < band(ep);
    const swing =
      gap2 >= T.greatSwingGap &&
      i.expectedBeforeOpponentMove != null &&
      band(ep) > band(i.expectedBeforeOpponentMove) &&
      !(ep >= T.decidedHigh && i.expectedBeforeOpponentMove >= 0.65);
    if (onlyMove || swing) {
      needsVerification = true;
      if (i.verified) return done('great', onlyMove ? 'only move that keeps the outcome' : 'critical move that changes the outcome');
      reasons.push('great candidate, awaiting verification');
    }
  }

  // 5. Miss: failing to punish the opponent's error, or missing a short forced mate.
  const decisiveBlunder = ep < 0.2 && loss >= 0.3;
  if (
    i.opponentPrevLoss != null &&
    i.opponentPrevLoss >= T.missOpponentLoss &&
    i.expectedBeforeOpponentMove != null &&
    eb - i.expectedBeforeOpponentMove >= T.missRecoverShare * i.opponentPrevLoss &&
    loss >= T.missOwnLoss &&
    !decisiveBlunder
  ) {
    return done('miss', 'did not punish the opponent’s previous mistake');
  }
  if (
    mateBest != null && mateBest > 0 && mateBest <= T.missedMateMaxMoves &&
    !(matePlayed != null && matePlayed > 0) &&
    loss >= T.missOwnLoss && !decisiveBlunder
  ) {
    return done('miss', `missed a forced mate in ${mateBest}`);
  }

  // Mate-to-mate: E does not change, grade by distance.
  if (mateBest != null && matePlayed != null && Math.sign(mateBest) === Math.sign(matePlayed) && !i.playedIsBest) {
    if (mateBest > 0) {
      const slower = matePlayed - mateBest;
      if (slower <= 0) return done('best', 'keeps the fastest forced mate');
      return done(slower <= 2 ? 'excellent' : 'good', `still mates, ${slower} move(s) slower`);
    }
    // Being mated either way: longer resistance is better, never worse than good.
    const faster = -mateBest - -matePlayed; // positive = allows a quicker mate
    if (faster <= 0) return done('best', 'longest resistance against a forced mate');
    return done(faster <= 2 ? 'excellent' : 'good', 'mate was unavoidable; allows it slightly sooner');
  }

  // 6–11. Bands
  let c: MoveClassification =
    i.playedIsBest || loss < T.best ? 'best'
      : loss < T.excellent ? 'excellent'
        : loss < T.good ? 'good'
          : loss < T.inaccuracy ? 'inaccuracy'
            : loss < T.mistake ? 'mistake'
              : 'blunder';
  let why = `expected-points loss ${loss.toFixed(3)}`;

  // Allowing a forced mate that did not exist is a blunder, unless the game was already lost.
  if (matePlayed != null && matePlayed < 0 && !(mateBest != null && mateBest < 0) && eb > T.decidedLow) {
    c = 'blunder';
    why = 'allows a forced mate';
  } else if (
    // Already-decided guard: hopeless or totally winning positions with the outcome unchanged.
    (eb <= T.decidedLow || ep >= T.decidedHigh) && band(eb) === band(ep) &&
    (c === 'mistake' || c === 'blunder')
  ) {
    c = 'inaccuracy';
    why += '; capped: the game was already decided either way';
  }
  return done(c, why);
}
