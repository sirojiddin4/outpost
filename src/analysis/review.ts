/**
 * Turns engine evaluations of every main-line position into per-move analysis and a game summary.
 * Pure: identical inputs give identical output, so a cached set of evaluations can be re-classified
 * when the classifier version changes, without re-running the engine.
 */
import { Chess, type PieceSymbol } from 'chess.js';
import type { EngineLine, EngineScore, PositionEval } from '../engine/types';
import type { Color, ParsedGame, PlyRecord } from '../pgn/types';
import { epd, type OpeningInfo, type OpeningMap } from '../openings/book';
import { CLASSIFICATIONS, CLASSIFIER_VERSION, classifyMove, type MoveClassification } from './classify';
import { detectPhases, type Phase } from './phases';
import { detectSacrifice } from './sacrifice';
import { detectFacts, type CoachFact } from '../coach/facts';
import { compose, type CoachOutput } from '../coach/compose';
import {
  accuracyItems, aggregateAccuracy, band, centipawnLoss, expectedScore, winPercent, type AccuracyItem,
} from './scores';

export interface VisualAnnotations {
  arrows: { from: string; to: string; color: string }[];
  highlightedSquares: { square: string; color: string }[];
}

export interface MoveAnalysis {
  ply: number;
  moveNumber: number;
  player: Color;

  playedMove: string;
  playedMoveUci: string;
  bestMove: string;
  bestMoveUci: string;

  fenBefore: string;
  fenAfter: string;

  /** White-POV pawns (null when the score is a mate). */
  evaluationBefore: number | null;
  evaluationAfter: number | null;
  /** White-POV mate distance (positive = White mates). */
  mateBefore: number | null;
  mateAfter: number | null;

  centipawnLoss: number | null;
  /** Expected-score loss for the mover, 0..1. */
  winningChanceLoss: number;
  accuracy: number;
  classification: MoveClassification;

  /** SAN, starting with the best move from fenBefore. */
  bestVariation: string[];
  /** SAN lines for MultiPV ranks 2..n. */
  alternativeVariations: string[][];

  tacticalThemes: string[];
  explanation: string;
  improvementSuggestion: string;
  learningPoint: string;

  analysisDepth: number;
  confidence: 'low' | 'medium' | 'high';

  visualAnnotations: VisualAnnotations;

  // --- extensions
  scoreBefore: EngineScore;
  scoreAfter: EngineScore;
  expectedBefore: number;
  expectedAfter: number;
  secondBestGap: number | null;
  phase: Phase;
  inBook: boolean;
  isSacrifice: boolean;
  /** UCI continuation after the played move (engine), used by the coach. */
  playedContinuation: string[];
  /** Engine best line (UCI) from fenBefore. */
  bestLineUci: string[];
  /** Verified facts behind the coach text (see src/coach/facts.ts). */
  facts: CoachFact[];
  coach: CoachOutput;
  verified: boolean;
  needsVerification: boolean;
  reasons: string[];
}

export type ClassCounts = Record<MoveClassification, number>;

export interface PlayerSummary {
  color: Color;
  name: string;
  rating: number | null;
  accuracy: number | null;
  moves: number;
  counts: ClassCounts;
  acpl: number | null;
  phaseAccuracy: Record<Phase, number | null>;
}

export interface ReviewSummary {
  white: PlayerSummary;
  black: PlayerSummary;
  /** Plies where the outcome band (losing / balanced / winning) changed. */
  turningPoints: number[];
  largestLosses: Record<Color, number[]>;
  strongestMoves: Record<Color, number[]>;
  /** White-POV engine assessment of the final position (separate from the real result). */
  finalEvaluation: EngineScore | null;
}

export interface Review {
  classifierVersion: string;
  moves: MoveAnalysis[];
  summary: ReviewSummary;
  /** White-POV win% per position (index 0 = start), for the graph. */
  whiteWinPercents: number[];
  /** White-POV best-line score per position (index 0 = start), for the eval bar and graph. */
  positionScores: EngineScore[];
  /** Analysis depth reached per position. */
  positionDepths: number[];
}

const ARROW_BEST = '#7cb342cc';
const CLASS_COLOR: Record<MoveClassification, string> = {
  brilliant: '#21b5a8', great: '#4f8fd8', best: '#7cb342', excellent: '#9ccc65', good: '#8fa98a', book: '#b08d6a',
  forced: '#9a9590', inaccuracy: '#f2c14e', mistake: '#f08a32', miss: '#e5684f', blunder: '#d63a3a',
};

/** Replays UCI moves from a FEN and returns SAN. Throws if any move is illegal (an invariant). */
export function uciToSan(fen: string, uci: string[]): string[] {
  const g = new Chess(fen);
  return uci.map((u) => {
    const m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    return m.san;
  });
}

function emptyCounts(): ClassCounts {
  return Object.fromEntries(CLASSIFICATIONS.map((c) => [c, 0])) as ClassCounts;
}

function bestLine(ev: PositionEval): EngineLine {
  const l = ev.lines[0];
  if (!l) throw new Error(`No engine line for ${ev.fen}`);
  return l;
}

function pawnsOrNull(s: EngineScore): number | null {
  return s.mate != null ? null : (s.cp ?? 0) / 100;
}

export interface BuildOptions {
  openings: OpeningMap | null;
  opening: OpeningInfo | null;
  /** Plies whose positions were re-searched in pass 2, with the pass-1 loss for stability. */
  pass1Loss?: Map<number, number>;
  /** The reader's colour: the coach addresses that side as "you". */
  pov?: Color | null;
}

/**
 * @param evals PositionEval for every main-line position: evals[0] = start, evals[k] = after ply k.
 */
export function buildReview(game: ParsedGame, evals: PositionEval[], opts: BuildOptions): Review {
  const n = game.plies.length;
  if (evals.length !== n + 1) throw new Error(`Expected ${n + 1} evaluations, got ${evals.length}`);
  const startColor: Color = game.startFen.split(' ')[1] === 'b' ? 'black' : 'white';

  // Book flags: position after the ply is in the book, and all of the mover's earlier moves were book.
  const standardStart = game.startFen === new Chess().fen();
  const stillBook: Record<Color, boolean> = { white: true, black: true };
  const inBook: boolean[] = game.plies.map((p) => {
    const here = opts.openings != null && standardStart && epd(p.fenAfter) in opts.openings;
    const ok = stillBook[p.color] && here;
    if (!ok) stillBook[p.color] = false;
    return ok;
  });
  const lastBookPly = opts.opening?.lastBookPly ?? 0;
  const phases = detectPhases(game.plies.map((p) => p.fenBefore), lastBookPly);

  const whiteWinPercents = evals.map((e) => winPercent(bestLine(e).score, 'white'));
  const accItems: AccuracyItem[] = accuracyItems(whiteWinPercents, startColor);

  const moves: MoveAnalysis[] = [];
  for (let k = 0; k < n; k++) {
    const p: PlyRecord = game.plies[k]!;
    const before = evals[k]!;
    const after = evals[k + 1]!;
    const best = bestLine(before);
    const mover = p.color;

    const playedRank = before.lines.find((l) => l.uci[0] === p.uci);
    const playedScore = playedRank ? playedRank.score : bestLine(after).score;
    const playedContinuation = playedRank ? playedRank.uci.slice(1) : bestLine(after).uci;
    const playedIsBest = best.uci[0] === p.uci;
    const second = before.lines.find((l) => l.rank === 2) ?? null;

    const prev = moves[k - 1];
    const prevPly = game.plies[k - 1];
    const legalMoveCount = new Chess(p.fenBefore).moves().length;
    const sac = detectSacrifice(p.fenBefore, p.uci, mover, playedContinuation);

    const res = classifyMove({
      mover,
      legalMoveCount,
      inBook: inBook[k]!,
      bestScore: best.score,
      playedScore,
      secondScore: second?.score ?? null,
      playedIsBest,
      expectedBeforeOpponentMove: k >= 1 ? expectedScore(bestLine(evals[k - 1]!).score, mover) : null,
      opponentPrevLoss: prev ? prev.winningChanceLoss : null,
      isSacrifice: sac.isSacrifice,
      isRecapture: !!(prevPly?.captured && p.captured && prevPly.to === p.to),
      verified: before.verified,
    });

    const bestVariation = uciToSan(p.fenBefore, best.uci);
    const alternativeVariations = before.lines.slice(1).map((l) => uciToSan(p.fenBefore, l.uci));

    const pass1 = opts.pass1Loss?.get(p.ply);
    const critical = res.loss >= 0.05 || res.needsVerification;
    const confidence: MoveAnalysis['confidence'] = before.verified
      ? pass1 == null || Math.abs(pass1 - res.loss) < 0.03 ? 'high' : 'medium'
      : critical ? 'low' : 'medium';

    const color = CLASS_COLOR[res.classification];
    const visualAnnotations: VisualAnnotations = {
      arrows: playedIsBest || res.classification === 'book' || res.classification === 'forced'
        ? []
        : [{ from: best.uci[0]!.slice(0, 2), to: best.uci[0]!.slice(2, 4), color: ARROW_BEST }],
      highlightedSquares: [{ square: p.from, color: `${color}66` }, { square: p.to, color: `${color}aa` }],
    };

    const facts = detectFacts({
      fenBefore: p.fenBefore, player: mover, playedUci: p.uci, playedContinuation, bestLine: best.uci,
      prevCapture: prevPly?.captured ? { to: prevPly.to, captured: prevPly.captured as PieceSymbol } : null,
      scoreBefore: best.score, scoreAfter: playedScore, phase: phases[k]!, ply: p.ply, isSacrifice: sac.isSacrifice,
      loss: res.loss, classification: res.classification,
    });
    const coach = compose({
      fenBefore: p.fenBefore, player: mover, san: p.san, playedUci: p.uci, bestUci: best.uci[0]!, bestLine: best.uci,
      playedContinuation, classification: res.classification, scoreBefore: best.score, scoreAfter: playedScore,
      openingName: opts.opening?.name ?? null, facts, pov: opts.pov ?? null,
    });

    moves.push({
      ply: p.ply,
      moveNumber: p.moveNumber,
      player: mover,
      playedMove: p.san,
      playedMoveUci: p.uci,
      bestMove: bestVariation[0]!,
      bestMoveUci: best.uci[0]!,
      fenBefore: p.fenBefore,
      fenAfter: p.fenAfter,
      evaluationBefore: pawnsOrNull(best.score),
      evaluationAfter: pawnsOrNull(playedScore),
      mateBefore: best.score.mate,
      mateAfter: playedScore.mate,
      centipawnLoss: legalMoveCount === 1 ? null : Math.round(centipawnLoss(best.score, playedScore, mover)),
      winningChanceLoss: res.loss,
      accuracy: accItems[k]?.accuracy ?? 100,
      classification: res.classification,
      bestVariation,
      alternativeVariations,
      tacticalThemes: coach.themes,
      explanation: coach.sentences.map((s) => s.text).join(' '),
      improvementSuggestion: coach.improvement,
      learningPoint: coach.learningPoint,
      analysisDepth: before.depth,
      confidence,
      visualAnnotations,
      scoreBefore: best.score,
      scoreAfter: playedScore,
      expectedBefore: res.expectedBest,
      expectedAfter: res.expectedPlayed,
      secondBestGap: res.secondGap,
      phase: phases[k]!,
      inBook: inBook[k]!,
      isSacrifice: sac.isSacrifice,
      playedContinuation,
      bestLineUci: best.uci,
      facts,
      coach,
      verified: before.verified,
      needsVerification: res.needsVerification,
      reasons: res.reasons,
    });
  }

  return {
    classifierVersion: CLASSIFIER_VERSION,
    moves,
    summary: summarise(game, moves, accItems, evals),
    whiteWinPercents,
    positionScores: evals.map((e) => bestLine(e).score),
    positionDepths: evals.map((e) => e.depth),
  };
}

function summarise(game: ParsedGame, moves: MoveAnalysis[], accItems: AccuracyItem[], evals: PositionEval[]): ReviewSummary {
  const player = (color: Color): PlayerSummary => {
    const mine = moves.filter((m) => m.player === color);
    const items = accItems.filter((_, i) => moves[i]?.player === color);
    const counts = emptyCounts();
    for (const m of mine) counts[m.classification]++;
    const cpl = mine.map((m) => m.centipawnLoss).filter((x): x is number => x != null);
    const phaseAccuracy = Object.fromEntries(
      (['opening', 'middlegame', 'endgame'] as Phase[]).map((ph) => {
        const sel = items.filter((_, i) => mine[i]?.phase === ph);
        return [ph, sel.length >= 3 ? aggregateAccuracy(sel) : null];
      }),
    ) as Record<Phase, number | null>;
    return {
      color,
      name: color === 'white' ? game.meta.white : game.meta.black,
      rating: color === 'white' ? game.meta.whiteElo : game.meta.blackElo,
      accuracy: aggregateAccuracy(items),
      moves: mine.length,
      counts,
      acpl: cpl.length ? cpl.reduce((a, b) => a + b, 0) / cpl.length : null,
      phaseAccuracy,
    };
  };

  const turningPoints: number[] = [];
  for (let k = 0; k < moves.length; k++) {
    const eBefore = expectedScore(bestLine(evals[k]!).score, 'white');
    const eAfter = expectedScore(bestLine(evals[k + 1]!).score, 'white');
    if (band(eBefore) !== band(eAfter) && Math.abs(eAfter - eBefore) >= 0.15) turningPoints.push(k + 1);
  }

  const byColor = <T,>(f: (c: Color) => T): Record<Color, T> => ({ white: f('white'), black: f('black') });
  const largestLosses = byColor((c) =>
    moves.filter((m) => m.player === c && m.winningChanceLoss >= 0.05)
      .sort((a, b) => b.winningChanceLoss - a.winningChanceLoss).slice(0, 3).map((m) => m.ply),
  );
  const strongestMoves = byColor((c) => {
    const rank = (m: MoveAnalysis) =>
      m.classification === 'brilliant' ? 3 : m.classification === 'great' ? 2 : m.classification === 'best' ? 1 : 0;
    return moves
      .filter((m) => m.player === c && rank(m) > 0 && (rank(m) > 1 || (m.secondBestGap ?? 0) >= 0.1))
      .sort((a, b) => rank(b) - rank(a) || (b.secondBestGap ?? 0) - (a.secondBestGap ?? 0))
      .slice(0, 3).map((m) => m.ply);
  });

  return {
    white: player('white'),
    black: player('black'),
    turningPoints,
    largestLosses,
    strongestMoves,
    finalEvaluation: evals.length ? bestLine(evals[evals.length - 1]!).score : null,
  };
}
