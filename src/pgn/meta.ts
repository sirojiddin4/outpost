import type { Color, GameMeta, GameResult, TerminationKind, TimeControl } from './types';

export interface FinalPosition {
  checkmate: boolean; stalemate: boolean; insufficient: boolean; threefold: boolean; fifty: boolean;
  /** Side to move in the final position. */
  turn: Color;
}

const UNKNOWN = new Set(['', '?', '-', '??', '????.??.??']);

function clean(v: string | undefined): string | null {
  if (v == null) return null;
  const t = v.trim();
  return UNKNOWN.has(t) ? null : t;
}

function parseElo(v: string | undefined): number | null {
  const c = clean(v);
  if (!c || !/^\d{1,4}$/.test(c)) return null;
  return Number(c);
}

export function parseTimeControl(raw: string | undefined): TimeControl | null {
  const c = clean(raw);
  if (!c) return null;
  const corr = /^\d+\/(\d+)$/.exec(c);
  if (corr) {
    const days = Math.round(Number(corr[1]) / 86400);
    return { raw: c, baseSeconds: null, incrementSeconds: 0, category: 'correspondence', label: days ? `${days} day${days > 1 ? 's' : ''} / move · Correspondence` : 'Correspondence' };
  }
  const m = /^(\d+)(?:\+(\d+))?$/.exec(c);
  if (!m) return { raw: c, baseSeconds: null, incrementSeconds: 0, category: 'unknown', label: c };
  const base = Number(m[1]);
  const inc = m[2] ? Number(m[2]) : 0;
  // Lichess-style estimate: base + 40 × increment.
  const est = base + 40 * inc;
  const category = est < 180 ? 'bullet' : est < 480 ? 'blitz' : est < 1500 ? 'rapid' : 'classical';
  const baseLabel = base % 60 === 0 ? String(base / 60) : (base / 60).toFixed(1).replace(/\.0$/, '');
  const name = category[0]!.toUpperCase() + category.slice(1);
  const label = inc ? `${baseLabel}+${inc} · ${name}` : `${baseLabel} min · ${name}`;
  return { raw: c, baseSeconds: base, incrementSeconds: inc, category, label };
}

export function normaliseResult(v: string | undefined): GameResult | null {
  const c = v?.trim();
  if (c === '1-0' || c === '0-1' || c === '1/2-1/2' || c === '*') return c;
  if (c === '½-½') return '1/2-1/2';
  return null;
}

/**
 * Determines how the game ended. The board state takes priority (checkmate/stalemate are facts of
 * the final position); otherwise the Termination tag text is interpreted.
 */
export function classifyTermination(
  termination: string | null,
  result: GameResult,
  finalPosition: FinalPosition,
): TerminationKind {
  if (finalPosition.checkmate) return 'checkmate';
  if (finalPosition.stalemate) return 'stalemate';
  const t = (termination ?? '').toLowerCase();
  if (/on time|time forfeit|flag|timeout|time\b/.test(t)) {
    // "Game drawn by timeout vs insufficient material" is still a time result.
    return 'time';
  }
  if (/resign/.test(t)) return 'resignation';
  if (/abandon/.test(t)) return 'abandoned';
  if (/agree/.test(t)) return 'agreement';
  if (/repetition/.test(t)) return 'repetition';
  if (/insufficient/.test(t)) return 'insufficient';
  if (/50|fifty/.test(t)) return 'fifty-move';
  if (/checkmate/.test(t)) return 'checkmate';
  if (/stalemate/.test(t)) return 'stalemate';
  if (result === '1/2-1/2') {
    if (finalPosition.insufficient) return 'insufficient';
    if (finalPosition.threefold) return 'repetition';
    if (finalPosition.fifty) return 'fifty-move';
  }
  return 'unknown';
}

export function describeResult(result: GameResult, kind: TerminationKind): string {
  const winner: Color | null = result === '1-0' ? 'white' : result === '0-1' ? 'black' : null;
  const W = winner === 'white' ? 'White' : 'Black';
  if (result === '*') return 'Game in progress or result unknown';
  if (winner) {
    switch (kind) {
      case 'checkmate': return `${W} won by checkmate`;
      case 'time': return `${W} won on time`;
      case 'resignation': return `${W} won by resignation`;
      case 'abandoned': return `${W} won — game abandoned`;
      default: return `${W} won`;
    }
  }
  switch (kind) {
    case 'stalemate': return 'Draw by stalemate';
    case 'agreement': return 'Draw by agreement';
    case 'repetition': return 'Draw by repetition';
    case 'insufficient': return 'Draw by insufficient material';
    case 'fifty-move': return 'Draw by the 50-move rule';
    case 'time': return 'Draw — timeout vs insufficient material';
    default: return 'Draw';
  }
}

export function buildMeta(
  tags: Record<string, string>,
  resultFromMovetext: GameResult | null,
  finalPosition: FinalPosition,
  warnings: string[],
): GameMeta {
  const tagResult = normaliseResult(tags.Result);
  let result: GameResult = tagResult ?? resultFromMovetext ?? '*';
  if (tagResult && resultFromMovetext && tagResult !== resultFromMovetext) {
    warnings.push(`Result tag "${tagResult}" differs from the movetext result "${resultFromMovetext}"; using the tag.`);
  }
  // A checkmate on the board settles the result even when the PGN omitted it.
  if (result === '*' && finalPosition.checkmate) result = finalPosition.turn === 'white' ? '0-1' : '1-0';
  if (result === '*' && finalPosition.stalemate) result = '1/2-1/2';
  const termination = clean(tags.Termination);
  const terminationKind = classifyTermination(termination, result, finalPosition);
  return {
    tags,
    event: clean(tags.Event),
    site: clean(tags.Site),
    date: clean(tags.Date ?? tags.UTCDate),
    white: clean(tags.White) ?? 'White King',
    black: clean(tags.Black) ?? 'Black King',
    whiteElo: parseElo(tags.WhiteElo),
    blackElo: parseElo(tags.BlackElo),
    result,
    winner: result === '1-0' ? 'white' : result === '0-1' ? 'black' : null,
    termination,
    terminationKind,
    resultDescription: describeResult(result, terminationKind),
    timeControl: parseTimeControl(tags.TimeControl),
    ecoTag: clean(tags.ECO),
    openingTag: clean(tags.Opening),
  };
}
