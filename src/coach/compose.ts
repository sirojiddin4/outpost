/**
 * Facts → prose and board illustrations (ARCHITECTURE §7.3–7.4).
 * Every sentence that names a move or a square records the facts it is built from (`facts`), and every
 * move it names is produced by replaying that fact's evidence line through chess.js.
 */
import { Chess } from 'chess.js';
import type { EngineScore } from '../engine/types';
import type { Color } from '../pgn/types';
import { formatScore } from '../analysis/scores';
import type { CoachFact, FactPiece } from './facts';
import { PIECE_NAME } from './geometry';
import { GENERIC_PRINCIPLE, PRINCIPLES } from './principles';

export interface CoachSentence {
  text: string;
  role: 'context' | 'why' | 'answer' | 'better' | 'fallback';
  /** Indices into the move's facts that this sentence is built from. */
  facts: number[];
}

export interface IllustrationStep {
  fen: string;
  uci: string | null;
  /** Numbered SAN of the move that led here ("15.Qxh7+"), or null for the starting position. */
  label: string | null;
  arrows: { from: string; to: string; brush: 'best' | 'threat' | 'tactic' | 'played' }[];
  circles: { square: string; brush: 'best' | 'threat' | 'tactic' }[];
}

export interface Illustration {
  id: string;
  title: string;
  /** Fact index it illustrates, or null for a plain engine line. */
  fact: number | null;
  steps: IllustrationStep[];
  /** Step to open on (the key moment). */
  focus: number;
}

export interface CoachOutput {
  sentences: CoachSentence[];
  improvement: string;
  learningPoint: string;
  themes: string[];
  illustrations: Illustration[];
}

export interface ComposeInput {
  fenBefore: string;
  player: Color;
  san: string;
  playedUci: string;
  bestUci: string;
  bestLine: string[];
  playedContinuation: string[];
  classification: string;
  scoreBefore: EngineScore;
  scoreAfter: EngineScore;
  openingName: string | null;
  facts: CoachFact[];
  /** The colour the reader played; that side is addressed as "you". */
  pov: Color | null;
}

const otherColor = (c: Color): Color => (c === 'white' ? 'black' : 'white');
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** SAN with move numbers for a UCI line from `fen`. Throws on an illegal move (an invariant). */
export function numberedLine(fen: string, uci: string[]): { san: string[]; labels: string[]; fens: string[] } {
  const g = new Chess(fen);
  const san: string[] = [], labels: string[] = [], fens: string[] = [];
  for (const u of uci) {
    const num = g.moveNumber(), white = g.turn() === 'w';
    const m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    san.push(m.san);
    labels.push(`${num}${white ? '.' : '…'}${m.san}`);
    fens.push(g.fen());
  }
  return { san, labels, fens };
}

/** "15.Qxh7+ Kf8 16.Qh8#" from labels, dropping repeated move numbers. */
function joinLine(labels: string[]): string {
  return labels.map((l, i) => (i > 0 && l.includes('…') ? l.replace(/^\d+…/, '') : l)).join(' ');
}

/** Net material in words; exact for the common amounts, otherwise "material (+n)". */
function material(v: number): string {
  const exact: Record<number, string> = { 1: 'a pawn', 2: 'two pawns', 3: 'a piece', 5: 'a rook’s worth of material', 9: 'a queen’s worth of material' };
  return exact[v] ?? `material (+${v})`;
}

const pname = (p: FactPiece | undefined) => (p ? PIECE_NAME[p.type] : 'piece');
const at = (p: FactPiece | undefined) => (p ? `the ${pname(p)} on ${p.sq}` : 'a piece');

/** ": 1.Qh5 … 3.Qf7#" when the line reaches mate, otherwise ", starting 1.Qh5 …". */
function mateLine(labels: string[]): string {
  if (!labels.length) return '';
  return labels.at(-1)!.includes('#') ? `: ${joinLine(labels)}` : `, starting ${joinLine(labels)}`;
}

/** A pinned piece that cannot move along the pin line at all (knights; bishops on files/ranks; rooks on diagonals). */
function stuck(f: CoachFact): boolean {
  const [a, b] = [f.squares[0]!, f.squares[1]!];
  const straight = a[0] === b[0] || a[1] === b[1];
  const t = f.pieces[1]?.type;
  return t === 'n' || (t === 'b' && straight) || (t === 'r' && !straight);
}

function mateText(n: number | undefined): string {
  return n ? `mate in ${n}` : 'mate';
}

export function compose(input: ComposeInput): CoachOutput {
  const { facts, player } = input;
  const opp = otherColor(player);
  const who = (c: Color) => (input.pov ? (c === input.pov ? 'you' : 'your opponent') : c === 'white' ? 'White' : 'Black');
  const Who = (c: Color) => cap(who(c));
  const conj = (c: Color, base: string, s: string) => (who(c) === 'you' ? base : s);

  const lines = facts.map((f) => numberedLine(input.fenBefore, f.evidence));
  const sentences: CoachSentence[] = [];
  const used = new Set<number>();

  /** Present-tense clause describing fact k, starting with its key move. */
  const describe = (k: number): string | null => {
    const f = facts[k]!, L = lines[k]!;
    const key = L.labels[f.atPly] ?? '';
    const rest = joinLine(L.labels.slice(f.atPly + 1));
    const p = f.pieces;
    switch (f.kind) {
      case 'mateAllowed': return `${Who(f.side)} ${conj(f.side, 'have', 'has')} a forced ${mateText(f.value)}${mateLine(L.labels.slice(1))}.`;
      case 'mateMissed': return `${Who(f.side)} had a forced ${mateText(f.value)}${mateLine(L.labels)}.`;
      case 'mate': return f.value ? `${key} forces ${mateText(f.value)}${rest ? mateLine(L.labels.slice(1)) : ''}.` : `${key} is checkmate.`;
      case 'backRank': return `It is a back-rank mate: ${at(p[1])} is stuck on its first rank when ${at(p[0])} arrives.`;
      case 'fork': {
        const t = p.slice(1).map(at);
        return `${key} forks ${t.slice(0, -1).join(', ')} and ${t.at(-1)}${rest ? ` (${rest})` : ''}${f.value && f.value >= 2 ? `, winning ${material(f.value)}` : ''}.`;
      }
      case 'pin': return f.detail === 'absolute'
        ? `${key} pins ${at(p[1])} to the king${stuck(f) ? ' — it cannot legally move' : ''}${rest ? `, and ${rest} follows` : ''}.`
        : `${key} pins ${at(p[1])} to ${at(p[2])}${rest ? `, and ${rest} wins material` : ''}.`;
      case 'skewer': return `${key} skewers ${at(p[1])}: once it moves, ${at(p[2])} behind it is lost (${rest}).`;
      case 'discovered': return f.detail === 'check'
        ? `${key} uncovers a discovered check from ${at(p[0])}.`
        : `${key} uncovers an attack by ${at(p[0])} on ${at(p[2])}, which falls (${rest}).`;
      case 'trapped': return `After ${key}, ${at(p[0])} is trapped — every square it can reach loses it${rest ? ` (${rest})` : ''}.`;
      case 'overload': return `The ${pname(p[0])} on ${f.squares[0]} is overloaded: it guards both ${f.squares[1]} and ${f.squares[2]}. ${key} exploits it: ${joinLine(L.labels.slice(f.atPly))}.`;
      case 'deflection': return `${key} lures the ${pname(p[0])} away from ${f.squares[0]}, and then ${L.labels[f.atPly + 2]} lands on ${f.squares[2]}, the square it was guarding.`;
      case 'hanging': return f.detail === 'undefended'
        ? `${key} wins ${at(p[1])}, which was undefended.`
        : `${key} wins ${material(f.value ?? 2)}: ${at(p[1])} had too few defenders${rest ? ` (${rest})` : ''}.`;
      case 'promotion': return `${key} promotes the pawn.`;
      case 'materialSwing': return `The sequence ${joinLine(L.labels.slice(f.atPly))} nets ${Who(f.side) === 'You' ? 'you' : who(f.side) === 'your opponent' ? 'your opponent' : Who(f.side)} ${material(f.value ?? 2)}.`;
      case 'sacSound': return `${key} gives up ${at(p[0])} on purpose; the engine line ${joinLine(L.labels)} shows it is sound.`;
      case 'sacUnsound': return `${key} gives up material, but the engine finds no compensation: ${joinLine(L.labels)}.`;
      case 'kingSafety': return f.detail === 'driven'
        ? `${key} drives the king to ${f.squares[1]} (${L.labels[f.atPly + 1]}), and it can no longer castle.`
        : f.detail === 'castling'
        ? `${key} moves the king and gives up the right to castle.`
        : `${key} pushes a pawn in front of the king on ${f.squares[2]}, loosening its shelter.`;
      case 'development': return `${key} brings the queen out while ${f.value} minor pieces are still at home.`;
      case 'pawnStructure': return f.detail === 'doubled'
        ? `${key} leaves doubled pawns on the ${f.squares.join('- and ')}-file.`
        : `${key} leaves an isolated pawn on the ${f.squares.join('- and ')}-file.`;
      case 'rookActivity': return f.detail === 'seventh'
        ? `${key} puts the rook on the seventh rank.`
        : `${key} puts the rook on the ${f.detail} ${f.squares[0]![0]}-file.`;
      default: return null;
    }
  };

  const say2 = (k: number, role: CoachSentence['role'], prefix: string) => {
    const d = describe(k);
    if (!d) return false;
    used.add(k);
    // A leading move label ("15.Qxh7+") or a side name stays as is; other words are lower-cased after a prefix.
    const body = !prefix || /^\d/.test(d) || /^(White|Black|You)\b/.test(d) ? d : d.charAt(0).toLowerCase() + d.slice(1);
    sentences.push({ text: prefix + body, role, facts: [k] });
    return true;
  };
  const say = (k: number, role: CoachSentence['role']) => say2(k, role, '');

  const tactical = (k: number) => facts[k]!.detail === 'driven' || !['engineLine', 'kingSafety', 'development', 'pawnStructure', 'rookActivity'].includes(facts[k]!.kind);
  const idx = facts.map((_, k) => k);
  const pick = (pred: (f: CoachFact, k: number) => boolean) => idx.find((k) => pred(facts[k]!, k)) ?? -1;
  const engineLine = (where: 'best' | 'played') => idx.find((k) => facts[k]!.kind === 'engineLine' && facts[k]!.where === where) ?? -1;

  const c = input.classification;
  const good = ['brilliant', 'great', 'best', 'excellent', 'good'].includes(c);
  const evB = formatScore(input.scoreBefore), evA = formatScore(input.scoreAfter);
  let primary = -1;
  let improvement = '';

  if (c === 'book') {
    sentences.push({ text: input.openingName ? `This is a known opening move (${input.openingName}).` : 'This is a known opening move.', role: 'context', facts: [] });
  } else if (c === 'forced') {
    sentences.push({ text: 'It was the only legal move.', role: 'context', facts: [] });
  } else if (good) {
    primary = pick((f, k) => f.where === 'played' && f.side === player && tactical(k));
    const sayLater = (k: number) => {
      const f = facts[k]!;
      return f.atPly > 0 && !['mate', 'mateMissed', 'mateAllowed', 'backRank', 'materialSwing'].includes(f.kind)
        ? say2(k, 'why', `After ${joinLine(lines[k]!.labels.slice(0, f.atPly))}, `)
        : say(k, 'why');
    };
    if (primary >= 0) {
      sayLater(primary);
      const second = pick((f, k) => k !== primary && f.where === 'played' && f.side === player && tactical(k) && f.kind !== facts[primary]!.kind
        && f.kind !== 'materialSwing');
      if (second >= 0) sayLater(second);
    } else {
      const pos = pick((f) => f.where === 'played' && f.side === player && f.kind === 'rookActivity');
      if (pos >= 0) { primary = pos; say(pos, 'why'); }
      const k = engineLine('played');
      if (k >= 0 && lines[k]!.labels.length > 1) {
        const L = lines[k]!;
        sentences.push({
          text: c === 'best' || c === 'great' || c === 'brilliant'
            ? `It is the engine’s top choice; the main line continues ${joinLine(L.labels.slice(1))}.`
            : `The engine’s line continues ${joinLine(L.labels.slice(1))}.`,
          role: 'fallback', facts: [k],
        });
      }
    }
    if (!['best', 'great', 'brilliant'].includes(c) && input.bestUci !== input.playedUci) {
      const b = engineLine('best');
      if (b >= 0) {
        improvement = `The engine’s first choice was ${lines[b]!.labels[0]} (${evB}).`;
        sentences.push({ text: improvement, role: 'better', facts: [b] });
      }
    }
  } else {
    // Inaccuracy, mistake, blunder, miss.
    const answer = pick((f, k) => f.where === 'played' && f.side === opp && tactical(k));
    const better = pick((f, k) => f.where === 'best' && f.side === player && tactical(k));
    const positional = pick((f) => f.where === 'played' && f.side === player && ['kingSafety', 'development', 'pawnStructure'].includes(f.kind));
    const unsound = pick((f) => f.kind === 'sacUnsound');

    if (c === 'miss' && better >= 0) {
      primary = better;
      const whose = who(opp) === 'you' ? 'Your' : `${Who(opp)}’s`;
      const fm = facts[better]!, lm = lines[better]!;
      const lead = fm.atPly > 0 && !['mateMissed', 'materialSwing'].includes(fm.kind) ? `after ${joinLine(lm.labels.slice(0, fm.atPly))}, ` : '';
      say2(better, 'better', `${whose} previous move left a chance: ${lead}`);
    }
    if (unsound >= 0 && !used.has(unsound)) { say(unsound, 'why'); if (primary < 0) primary = unsound; }
    if (answer >= 0) {
      const f = facts[answer]!;
      const prefix = f.kind === 'mateAllowed' || f.atPly <= 1 ? (f.kind === 'mateAllowed' ? '' : 'In reply, ') : `After ${joinLine(lines[answer]!.labels.slice(1, f.atPly))}, `;
      if (f.kind === 'mateAllowed') say(answer, 'answer');
      else say2(answer, 'answer', prefix);
      if (primary < 0) primary = answer;
    } else if (positional >= 0) {
      say(positional, 'why');
      if (primary < 0) primary = positional;
    }
    if (better >= 0 && !used.has(better)) {
      const fb = facts[better]!, Lb = lines[better]!;
      say2(better, 'better', fb.atPly > 0 && !['mateMissed', 'materialSwing'].includes(fb.kind)
        ? `Better was ${Lb.labels[0]}: after ${joinLine(Lb.labels.slice(0, fb.atPly))}, `
        : `Better was ${Lb.labels[0]}: `);
      if (primary < 0) primary = better;
    }
    const b = engineLine('best');
    if (b >= 0) {
      const L = lines[b]!;
      improvement = `Better was ${L.labels[0]} (${evB} instead of ${evA}).`;
      if (!used.has(better) || better < 0) {
        const pl = engineLine('played');
        const fallback = answer < 0 && positional < 0 && better < 0 && pl >= 0 && lines[pl]!.labels.length > 1;
        sentences.push(fallback
          ? { text: `After ${lines[pl]!.labels[0]}, the engine’s main line is ${joinLine(lines[pl]!.labels.slice(1))} (${evA}). Stronger was ${L.labels[0]} (${evB}), with the idea ${joinLine(L.labels.slice(1)) || L.labels[0]}.`, role: 'fallback', facts: [pl, b] }
          : { text: improvement, role: 'better', facts: [b] });
      } else {
        improvement = sentences.find((s) => s.facts.includes(better))?.text ?? improvement;
      }
    }
  }

  // Learning point keyed by the main fact.
  let learningPoint = good ? '' : GENERIC_PRINCIPLE.bad;
  if (primary >= 0) {
    const f = facts[primary]!;
    const pr = PRINCIPLES[f.kind];
    if (pr) learningPoint = f.side === player ? pr.gain : pr.loss;
  }
  if (c === 'book' || c === 'forced') learningPoint = '';

  const themes = [...new Set(facts.filter((f) => f.kind !== 'engineLine').map((f) => f.kind))];
  return {
    sentences, improvement, learningPoint, themes,
    illustrations: buildIllustrations(input, facts, lines, primary),
  };
}

// ---------------------------------------------------------------- illustrations

function shapesFor(f: CoachFact, step: number): Pick<IllustrationStep, 'arrows' | 'circles'> {
  const arrows: IllustrationStep['arrows'] = [], circles: IllustrationStep['circles'] = [];
  if (step !== f.atPly + 1) return { arrows, circles };
  const s = f.squares;
  switch (f.kind) {
    case 'fork':
      circles.push({ square: s[0]!, brush: 'tactic' });
      s.slice(1).forEach((t) => { arrows.push({ from: s[0]!, to: t, brush: 'threat' }); circles.push({ square: t, brush: 'threat' }); });
      break;
    case 'pin': case 'skewer':
      arrows.push({ from: s[0]!, to: s[2]!, brush: 'tactic' });
      circles.push({ square: s[1]!, brush: 'threat' });
      break;
    case 'discovered':
      arrows.push({ from: s[0]!, to: s[2]!, brush: 'threat' });
      circles.push({ square: s[2]!, brush: 'threat' });
      break;
    case 'trapped':
      circles.push({ square: s[0]!, brush: 'threat' });
      break;
    case 'overload': case 'deflection':
      circles.push({ square: s[1]!, brush: 'tactic' });
      arrows.push({ from: s[0]!, to: s[2]!, brush: 'threat' });
      break;
    case 'hanging':
      circles.push({ square: s[1]!, brush: 'threat' });
      break;
    case 'promotion':
      circles.push({ square: s[1]!, brush: 'best' });
      break;
    case 'backRank':
      circles.push({ square: s[1]!, brush: 'threat' });
      break;
    case 'kingSafety': case 'rookActivity':
      circles.push({ square: s.at(-1)!, brush: f.kind === 'kingSafety' ? 'threat' : 'best' });
      break;
  }
  return { arrows, circles };
}

const TITLE: Record<string, string> = {
  fork: 'Fork', pin: 'Pin', skewer: 'Skewer', discovered: 'Discovered attack', trapped: 'Trapped piece', overload: 'Overloaded defender',
  deflection: 'Deflection', hanging: 'Loose piece', promotion: 'Promotion', materialSwing: 'Winning material', mate: 'Forced mate',
  mateMissed: 'Missed mate', mateAllowed: 'Mate threat', backRank: 'Back-rank mate', sacSound: 'Sacrifice', sacUnsound: 'Unsound sacrifice',
  kingSafety: 'King safety', development: 'Development', pawnStructure: 'Pawn structure', rookActivity: 'Active rook', engineLine: 'Engine line',
};

function buildIllustrations(input: ComposeInput, facts: CoachFact[], lines: ReturnType<typeof numberedLine>[], primary: number): Illustration[] {
  const out: Illustration[] = [];
  const make = (k: number | null, uci: string[], title: string, focus: (n: number) => number, id: string) => {
    const L = k != null ? lines[k]! : numberedLine(input.fenBefore, uci);
    const f = k != null ? facts[k]! : null;
    const steps: IllustrationStep[] = [{ fen: input.fenBefore, uci: null, label: null, arrows: [], circles: [] }];
    L.fens.forEach((fen, i) => {
      const u = (k != null ? f!.evidence : uci)[i]!;
      const sh = f ? shapesFor(f, i + 1) : { arrows: [], circles: [] };
      steps.push({ fen, uci: u, label: L.labels[i]!, ...sh });
    });
    if (steps.length > 1) out.push({ id, title, fact: k, steps, focus: Math.min(focus(steps.length), steps.length - 1) });
  };
  if (primary >= 0 && facts[primary]!.kind !== 'engineLine') {
    const f = facts[primary]!;
    make(primary, f.evidence, TITLE[f.kind] ?? 'Idea', () => f.atPly + 1, 'why');
  }
  if (input.bestUci !== input.playedUci) make(null, input.bestLine.slice(0, 8), 'Best line', () => 1, 'best');
  make(null, [input.playedUci, ...input.playedContinuation].slice(0, 8), 'Game continuation (engine)', () => 1, 'played');
  return out;
}
