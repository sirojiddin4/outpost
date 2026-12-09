/**
 * Score normalisation and the expected-score / accuracy maths.
 *
 * Win% and accuracy re-implement the formulas published in Lichess's open-source code
 * (scalachess eval.scala `WinPercent`, lila AccuracyPercent.scala), verified 2026-12-09:
 *   win%      = 50 + 50 · (2 / (1 + exp(−0.00368208 · cp)) − 1),  cp clamped to ±1000, mate → ±1000
 *   accuracy  = 103.1668100711649 · exp(−0.04354415386753951 · Δwin%) − 3.166924740191411 + 1,
 *               100 when Δ ≤ 0, clamped to [0, 100]
 *   game acc. = (volatility-weighted mean + harmonic mean) / 2
 */
import type { EngineScore } from '../engine/types';
import type { Color } from '../pgn/types';

export const CP_CEILING = 1000;
const WIN_MULTIPLIER = -0.00368208;

/** Converts a White-POV score into the given side's point of view, as centipawns for win% (Lichess convention). */
export function cpForWinPercent(score: EngineScore, pov: Color): number {
  const white = whiteCpCeiled(score);
  return pov === 'white' ? white : -white;
}

/** White-POV centipawns clamped to ±1000; mates map to ±1000. */
export function whiteCpCeiled(score: EngineScore): number {
  if (score.mate != null) {
    if (score.mate === 0) return score.mated === 'white' ? -CP_CEILING : CP_CEILING;
    return score.mate > 0 ? CP_CEILING : -CP_CEILING;
  }
  return Math.max(-CP_CEILING, Math.min(CP_CEILING, score.cp ?? 0));
}

/** Lichess win% (0..100) for a centipawn value from some side's point of view. */
export function winPercentFromCp(cp: number): number {
  const c = Math.max(-CP_CEILING, Math.min(CP_CEILING, cp));
  const chances = Math.max(-1, Math.min(1, 2 / (1 + Math.exp(WIN_MULTIPLIER * c)) - 1));
  return 50 + 50 * chances;
}

/** Lichess-convention win% for `pov` (mate counts as ±1000 cp ⇒ ~97.5%). Used for accuracy. */
export function winPercent(score: EngineScore, pov: Color): number {
  return winPercentFromCp(cpForWinPercent(score, pov));
}

/**
 * Expected score in [0, 1] for `pov`, used by the classifier.
 * Unlike Lichess win%, a forced mate is a certain result: 1 for the mating side, 0 for the mated side.
 */
export function expectedScore(score: EngineScore, pov: Color): number {
  if (score.mate != null) {
    const whiteWins = score.mate === 0 ? score.mated === 'black' : score.mate > 0;
    return (whiteWins === (pov === 'white')) ? 1 : 0;
  }
  return winPercentFromCp(pov === 'white' ? score.cp ?? 0 : -(score.cp ?? 0)) / 100;
}

/** Mate distance from `pov`'s view: positive = pov mates in n, negative = pov gets mated in n, null = no mate. */
export function mateFor(score: EngineScore, pov: Color): number | null {
  if (score.mate == null) return null;
  if (score.mate === 0) return score.mated === pov ? -0.5 : 0.5; // already delivered; ±0.5 keeps sign
  return pov === 'white' ? score.mate : -score.mate;
}

/** Per-move accuracy from the mover's win% before and after (Lichess). */
export function moveAccuracy(winBefore: number, winAfter: number): number {
  if (winAfter >= winBefore) return 100;
  const diff = winBefore - winAfter;
  const raw = 103.1668100711649 * Math.exp(-0.04354415386753951 * diff) - 3.166924740191411 + 1;
  return Math.max(0, Math.min(100, raw));
}

function stdDev(xs: number[]): number {
  const mean = xs.reduce((a, b) => a + b, 0) / xs.length;
  return Math.sqrt(xs.reduce((a, x) => a + (x - mean) ** 2, 0) / xs.length);
}

const clamp = (x: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, x));

export interface AccuracyItem {
  mover: Color;
  /** Lichess per-move accuracy from consecutive position win% values. */
  accuracy: number;
  /** Volatility weight of the move's window. */
  weight: number;
}

/**
 * Lichess per-move accuracies and volatility weights.
 * @param whiteWinPercents White-POV win% of every position, INCLUDING the start position
 *        (length = plies + 1).
 * @param startColor side to move in the start position.
 */
export function accuracyItems(whiteWinPercents: number[], startColor: Color = 'white'): AccuracyItem[] {
  const n = whiteWinPercents.length;
  if (n < 2) return [];
  const windowSize = clamp(Math.floor((n - 1) / 10), 2, 8);
  const windows: number[][] = [];
  const pad = Math.min(windowSize, n) - 2;
  for (let i = 0; i < pad; i++) windows.push(whiteWinPercents.slice(0, windowSize));
  for (let i = 0; i + windowSize <= n; i++) windows.push(whiteWinPercents.slice(i, i + windowSize));
  const weights = windows.map((w) => clamp(stdDev(w), 0.5, 12));
  const out: AccuracyItem[] = [];
  for (let i = 0; i + 1 < n; i++) {
    const mover: Color = (i % 2 === 0) === (startColor === 'white') ? 'white' : 'black';
    const prev = whiteWinPercents[i]!;
    const next = whiteWinPercents[i + 1]!;
    const accuracy = mover === 'white' ? moveAccuracy(prev, next) : moveAccuracy(100 - prev, 100 - next);
    out.push({ mover, accuracy, weight: weights[i] ?? 0.5 });
  }
  return out;
}

/** Lichess aggregation: (volatility-weighted mean + harmonic mean) / 2. Null for no moves. */
export function aggregateAccuracy(items: AccuracyItem[]): number | null {
  if (!items.length) return null;
  const wsum = items.reduce((a, x) => a + x.weight, 0);
  const weighted = items.reduce((a, x) => a + x.accuracy * x.weight, 0) / wsum;
  const harmonic = items.length / items.reduce((a, x) => a + 1 / Math.max(x.accuracy, 1e-6), 0);
  return (weighted + harmonic) / 2;
}

/** Lichess game accuracy for both players. */
export function gameAccuracy(whiteWinPercents: number[], startColor: Color = 'white'): { white: number | null; black: number | null } {
  const items = accuracyItems(whiteWinPercents, startColor);
  return {
    white: aggregateAccuracy(items.filter((x) => x.mover === 'white')),
    black: aggregateAccuracy(items.filter((x) => x.mover === 'black')),
  };
}

/** Centipawn loss from the mover's view, using ±1000 clamped values (mates → ±1000). */
export function centipawnLoss(best: EngineScore, played: EngineScore, mover: Color): number {
  return Math.max(0, cpForWinPercent(best, mover) - cpForWinPercent(played, mover));
}

/** Outcome band from an expected score: losing / balanced / winning. */
export type Band = -1 | 0 | 1;
export function band(e: number): Band {
  return e < 0.35 ? -1 : e > 0.65 ? 1 : 0;
}

/** Graph value in pawns (White POV), clamped to ±10; mates pinned to ±10. */
export function graphPawns(score: EngineScore): number {
  if (score.mate != null) {
    if (score.mate === 0) return score.mated === 'white' ? -10 : 10;
    return score.mate > 0 ? 10 : -10;
  }
  return clamp((score.cp ?? 0) / 100, -10, 10);
}

/** Display string: "+1.4", "−0.3", "M3", "−M5", "#" (already mate). */
export function formatScore(score: EngineScore): string {
  if (score.mate != null) {
    if (score.mate === 0) return score.mated === 'white' ? '0-1' : '1-0';
    return score.mate > 0 ? `M${score.mate}` : `−M${-score.mate}`;
  }
  const p = (score.cp ?? 0) / 100;
  if (Math.abs(p) < 0.05) return '0.0';
  return (p > 0 ? '+' : '−') + Math.abs(p).toFixed(1);
}
