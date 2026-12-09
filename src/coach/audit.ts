/**
 * Self-check for coach output (PLAN Phase 4 acceptance): every sentence that names a square or a move
 * must be built from facts whose evidence replays legally, and every square / move it names must come
 * from those facts. Generic fallback text is only allowed when no relevant tactical fact exists.
 */
import type { MoveAnalysis } from '../analysis/review';
import { numberedLine } from './compose';

const SQUARE = /\b[a-h][1-8]\b/g;
// Moves: anything with a move number, or piece moves / pawn captures / promotions / castling.
// Bare squares ("on c3") are checked as squares instead.
const MOVE = String.raw`(?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8])(?:=[QRBN])?[+#]?|O-O(?:-O)?[+#]?`;
const SAN = new RegExp(String.raw`\d+(?:\.|…)(${MOVE})|(?<![\w.…])((?:[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8]|[a-h][1-8]=[QRBN])[+#]?|O-O(?:-O)?[+#]?)`, 'g');
const POSITIONAL = ['engineLine', 'kingSafety', 'development', 'pawnStructure', 'rookActivity'];

export function auditMove(m: MoveAnalysis): string[] {
  const problems: string[] = [];
  const tag = `${m.moveNumber}${m.player === 'white' ? '.' : '…'}${m.playedMove}`;
  for (const s of m.coach.sentences) {
    const squares = [...s.text.matchAll(SQUARE)].map((x) => x[0]);
    const sans = [...s.text.matchAll(SAN)].map((x) => (x[1] ?? x[2])!);
    if ((squares.length || sans.length) && !s.facts.length) { problems.push(`${tag}: sentence names squares/moves without a fact: "${s.text}"`); continue; }
    const okSquares = new Set<string>(), okSan = new Set<string>();
    for (const k of s.facts) {
      const f = m.facts[k];
      if (!f) { problems.push(`${tag}: sentence refers to missing fact ${k}`); continue; }
      let line;
      try { line = numberedLine(m.fenBefore, f.evidence); } catch (e) { problems.push(`${tag}: evidence of ${f.kind} does not replay: ${(e as Error).message}`); continue; }
      line.san.forEach((x) => okSan.add(x));
      if (f.where === 'played') okSan.add(m.playedMove);
      f.squares.forEach((x) => okSquares.add(x));
      f.pieces.forEach((p) => okSquares.add(p.sq));
      f.evidence.forEach((u) => { okSquares.add(u.slice(0, 2)); okSquares.add(u.slice(2, 4)); });
    }
    for (const q of squares) if (!okSquares.has(q) && !sans.some((x) => x.includes(q))) problems.push(`${tag}: square ${q} not backed by a fact in "${s.text}"`);
    for (const x of sans) if (!okSan.has(x)) problems.push(`${tag}: move ${x} not in evidence in "${s.text}"`);
    if (s.role === 'fallback') {
      const good = ['brilliant', 'great', 'best', 'excellent', 'good'].includes(m.classification);
      const relevant = m.facts.some((f) => (!POSITIONAL.includes(f.kind) || f.detail === 'driven') && (good
        ? f.where === 'played' && f.side === m.player
        : (f.where === 'best' && f.side === m.player) || (f.where === 'played' && f.side !== m.player)));
      if (relevant) problems.push(`${tag}: generic fallback used although a tactical fact exists: "${s.text}"`);
    }
  }
  return problems;
}

export function auditReview(moves: MoveAnalysis[]): string[] {
  return moves.flatMap(auditMove);
}
