/**
 * Facts → prose and board illustrations (ARCHITECTURE §7.3–7.4).
 * Every sentence that names a move or a square records the facts it is built from (`facts`), and every
 * move it names is produced by replaying that fact's evidence line through chess.js.
 */
import { Chess } from 'chess.js';
import type { EngineScore } from '../engine/types';
import type { Color } from '../pgn/types';
import type { CoachFact } from './facts';
import { PIECE_NAME } from './geometry';
import { PRINCIPLES } from './principles';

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

/** Keep the variation in the board replay. Explain only the main consequence here. */
export function compose(input: ComposeInput): CoachOutput {
  const { facts, player, classification } = input;
  const lines = facts.map(f => numberedLine(input.fenBefore, f.evidence));
  const played = facts.findIndex(f => f.kind === 'engineLine' && f.where === 'played');
  const best = facts.findIndex(f => f.kind === 'engineLine' && f.where === 'best');
  const bad = ['inaccuracy', 'mistake', 'miss', 'blunder'].includes(classification);
  const positional = ['development', 'pawnStructure', 'kingSafety'];
  const primary = facts.findIndex(f => {
    if (f.kind === 'engineLine') return false;
    if (f.kind === 'mate' || f.kind === 'mateAllowed' || f.kind === 'mateMissed') return true;
    if (classification === 'book' || classification === 'forced') return false;
    if (positional.includes(f.kind) && f.detail !== 'driven') return bad && f.where === 'played' && f.side === player;
    return bad ? (f.where === 'best' ? f.side === player : f.side !== player)
      : f.where === 'played' && f.side === player;
  });
  const f = facts[primary] ?? facts[played]!;
  const p = f.pieces;
  const name = (i: number) => p[i] ? PIECE_NAME[p[i]!.type] : 'piece';
  const actor = input.pov === f.side ? 'you' : input.pov ? 'your opponent' : cap(f.side);
  const missed = f.where === 'best';
  const lead = missed ? `${cap(actor)} missed a chance to` :
    f.side !== player ? `This lets ${actor}` : f.atPly ? `${cap(actor)} can now` : 'This move sets up a chance to';
  const explain = (): string => {
    if (!missed && f.atPly === 0 && f.side === player) {
      if (f.kind === 'hanging') return `The ${name(1)} ${f.detail === 'undefended' ? 'was undefended' : 'needed more protection'}, so taking it wins material.`;
      if (f.kind === 'pin') return `The ${name(1)} is pinned. Moving it off the line would expose the ${name(2)} behind it.`;
      if (f.kind === 'promotion') return `The pawn reaches the last rank and becomes a ${f.detail}.`;
    }
    switch (f.kind) {
      case 'mateAllowed': return f.value === 1 ? `This lets ${actor} deliver checkmate on the very next move.` : `This leaves the king exposed. ${cap(actor)} can now force checkmate in ${f.value} moves.`;
      case 'mateMissed': return f.value === 1 ? 'There was a checkmate in one here. Look for a check that covers every escape.' : `${cap(actor)} missed a forced checkmate in ${f.value} moves.`;
      case 'mate': return f.value ? `The king can’t escape. ${cap(actor)} can force checkmate in ${f.value} more ${f.value === 1 ? 'move' : 'moves'}.` : 'Checkmate! The king can’t escape and there’s no way to stop the check.';
      case 'backRank': return 'The king is boxed in on the back rank, so a check along that rank ends the game.';
      case 'fork': {
        const targets = name(1) === name(2) ? `both ${name(1)}s` : `the ${name(1)} and the ${name(2)}`;
        return !missed && !f.atPly ? `The ${name(0)} attacks ${targets} at once. That’s a fork.` : `${lead} attack ${targets} at once with the ${name(0)}.`;
      }
      case 'pin': return `${lead} pin the ${name(1)}. Moving it off the line would expose the ${name(2)} behind it.`;
      case 'skewer': return `${lead} attack the ${name(1)}. Once it moves, the ${name(2)} behind it is exposed.`;
      case 'discovered': return `${lead} open a line for the ${name(0)} to ${f.detail === 'check' ? 'give check' : 'attack the ' + name(2)}.`;
      case 'trapped': return `${lead} trap the ${name(0)}. It has no safe square left.`;
      case 'overload': return `${lead} exploit an overworked ${name(0)}. It can’t defend both targets at once.`;
      case 'deflection': return `${lead} draw the ${name(0)} away from the square it needs to defend.`;
      case 'hanging': return `${lead} win the ${name(1)}. ${f.detail === 'undefended' ? 'Nothing protects it.' : 'There aren’t enough defenders to save it.'}`;
      case 'promotion': return `${lead} turn a pawn into a ${f.detail}.`;
      case 'materialSwing': {
        const line = lines[primary]!;
        const capture = line.san.findIndex((san, i) => san.includes('x') && (i % 2 === 0) === (f.side === player));
        if (capture >= 0) {
          const g = new Chess(capture ? line.fens[capture - 1]! : input.fenBefore);
          const piece = g.move(line.san[capture]!).captured!;
          return `${lead} take the ${PIECE_NAME[piece]} and come out ahead after the exchanges.`;
        }
        return `${lead} gain material in the exchanges that follow.`;
      }
      case 'sacSound': return `The ${name(0)} is offered as a sacrifice. Look at what happens if it’s taken.`;
      case 'sacUnsound': return `Giving up the ${name(0)} costs too much. The follow-up doesn’t make up for the loss.`;
      case 'kingSafety': return f.detail === 'driven' ? `${lead} force the opposing king to move and take away castling rights.` : f.detail === 'castling' ? 'Moving the king now gives up the option to castle later.' : 'Pushing this pawn weakens the cover in front of the king.';
      case 'development': return 'The queen comes out early. The other side can gain time by developing a piece that attacks it.';
      case 'pawnStructure': return f.detail === 'doubled' ? 'Two pawns are now on the same file, so they can’t protect each other.' : 'This leaves an isolated pawn. It will need help from a piece if it comes under attack.';
      case 'rookActivity': return f.detail === 'seventh' ? 'The rook reaches the seventh rank, where it can attack pawns from the side.' : 'The rook now has a clear path along the file without a friendly pawn in its way.';
      default: {
        if (bad && f.replyIdea) {
          const reply = lines[played]!.san[1]!;
          return `Watch for ${reply}. It ${f.replyIdea}`;
        }
        if (classification !== 'forced' && f.detail?.startsWith('develops')) {
          return `This ${f.detail}`;
        }
        if (classification !== 'forced' && /^(attacks|helps defend|supports|takes|recaptures)/.test(f.detail ?? '')) {
          const piece = new Chess(input.fenBefore).move(input.san).piece;
          return `The ${PIECE_NAME[piece]} ${f.detail}`;
        }
        return `${classification === 'forced' ? 'This is the only legal move. It' : 'This'} ${f.detail}`;
      }
    }
  };
  const sentences: CoachSentence[] = [{ text: explain(), role: 'why', facts: [primary >= 0 ? primary : played] }];
  const improvement = best >= 0 ? `${lines[best]!.labels[0]} ${facts[best]!.detail}` : '';
  const learningPoint = primary >= 0 ? PRINCIPLES[f.kind]?.[f.side === player ? 'gain' : 'loss'] ?? '' : '';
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
