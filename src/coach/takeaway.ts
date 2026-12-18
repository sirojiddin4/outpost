import type { MoveAnalysis } from '../analysis/review';
import type { Color } from '../pgn/types';
import type { CoachFact } from './facts';

type Turn = Pick<MoveAnalysis, 'player' | 'classification' | 'facts' | 'winningChanceLoss' | 'moveNumber'>;

function lesson(f: CoachFact, side: Color): string | undefined {
  if (f.where === 'best' && f.side === side) {
    if (f.kind === 'mateMissed') return 'When the enemy king has few escape squares, look for a forcing check before taking material.';
    if (f.kind === 'fork') return 'Look for a square where one piece can attack two targets. Start with checks that also attack a loose piece.';
    if (f.kind === 'hanging') return 'After each enemy move, check what the piece stopped defending. You may be able to take something for free.';
  }
  if (f.where !== 'played') return;
  if (f.side === side && f.atPly === 0) {
    if (f.kind === 'development' && f.detail === 'queen')
      return 'Try developing a knight or bishop before bringing out your queen. If your opponent can chase her while developing, you lose time.';
    if (f.kind === 'kingSafety' && f.detail === 'shield')
      return 'Before pushing a pawn in front of your king, check which squares it will stop protecting.';
    if (f.kind === 'pawnStructure')
      return 'When you can recapture in two ways, compare the pawn structures. Prefer the one where your pawns can protect each other.';
  }
  if (f.side === side) return;
  switch (f.kind) {
    case 'mateAllowed': return 'Before you move, picture your opponent’s most dangerous check. Make sure your king can escape or you can stop the check.';
    case 'backRank': return 'When your king is boxed in by its own pawns, look for a safe escape square before a rook reaches the back rank.';
    case 'fork': return f.pieces.slice(1).filter(p => p.type === 'r').length >= 2
      ? 'When both rooks are exposed, check whether one enemy move can attack them together. Move one to safety or make sure it’s defended.'
      : 'Before settling on a move, check whether an enemy piece could attack two of your pieces at once.';
    case 'pin': case 'skewer': case 'discovered':
      return 'Watch for pieces lined up with your king or queen. Trace the open files and diagonals to spot attacks from rooks and bishops.';
    case 'hanging': case 'materialSwing': case 'trapped':
      return 'Before you move a defender, check what it leaves behind. Count how many times each exposed piece is attacked and defended.';
    case 'overload': case 'deflection':
      return 'If one piece protects two targets, ask what happens when it has to move. Give one target another defender.';
  }
}

/** Count one lesson per decision. Repeated mistakes and larger losses carry more weight. */
export function gameTakeaway(moves: readonly Turn[], side: Color): string {
  const themes = new Map<string, { weight: number; move: number; loss: number }>();
  for (const m of moves) {
    if (m.player !== side || !['miss', 'inaccuracy', 'mistake', 'blunder'].includes(m.classification)) continue;
    const tip = m.facts.map(f => lesson(f, side)).find(Boolean);
    if (!tip) continue;
    const prev = themes.get(tip);
    const loss = m.winningChanceLoss;
    themes.set(tip, {
      weight: (prev?.weight ?? 0) + 0.1 + loss,
      move: prev && prev.loss >= loss ? prev.move : m.moveNumber,
      loss: Math.max(prev?.loss ?? 0, loss),
    });
  }
  const top = [...themes].sort((a, b) => b[1].weight - a[1].weight)[0];
  if (top) return `${top[0]} Revisit move ${top[1].move} to practise.`;
  const hardest = moves.filter(m => m.player === side && !['book', 'forced'].includes(m.classification))
    .sort((a, b) => b.winningChanceLoss - a.winningChanceLoss)[0];
  return hardest
    ? `Replay move ${hardest.moveNumber} without the arrows. Compare two possible moves and predict your opponent’s strongest reply to each.`
    : 'Practise the opening by naming the purpose of each move. Which piece gets more active, and what does it attack or protect?';
}
