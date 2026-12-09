import { Chess, type Square } from 'chess.js';
import type { Color } from '../pgn/types';
import { PIECE_VALUE, materialBalance, see } from './material';

export interface SacrificeInfo {
  isSacrifice: boolean;
  /** Net material the mover offers (pawn units, positive = given up), by static exchange. */
  offered: number;
  /** Squares of the pieces offered. */
  squares: string[];
  /** Mover's material balance change after the first plies of the engine line. */
  balanceAfterLine: number;
}

/**
 * A move is a sacrifice when, after it, the opponent can win ≥ 2 pawn units net by static exchange
 * on one of the mover's pieces worth ≥ 3 (counting any material the move itself captured), and the
 * engine's continuation does not hand that material straight back within `plies` half-moves.
 * Pawn-only offers never qualify. Even trades never qualify.
 *
 * @param continuation engine's best line from the position AFTER the move (UCI), opponent to move.
 */
export function detectSacrifice(fenBefore: string, uci: string, mover: Color, continuation: string[], plies = 4): SacrificeInfo {
  const opp: Color = mover === 'white' ? 'black' : 'white';
  const g = new Chess(fenBefore);
  const d0 = materialBalance(fenBefore, mover);
  let move;
  try { move = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return none(); }
  const fenAfter = g.fen();
  const gainedByMove = materialBalance(fenAfter, mover) - d0;

  let worst = 0;
  const squares: string[] = [];
  const mine = mover === 'white' ? 'w' : 'b';
  g.board().forEach((row) =>
    row.forEach((p) => {
      if (!p || p.color !== mine || PIECE_VALUE[p.type] < 3 || p.type === 'k') return;
      const s = see(fenAfter, p.square as Square, opp);
      if (s > worst) { worst = s; squares.length = 0; squares.push(p.square); }
      else if (s === worst && s > 0) squares.push(p.square);
    }),
  );
  const offered = worst - gainedByMove;

  // Follow the engine line for a few plies to see whether material comes straight back.
  const line = new Chess(fenAfter);
  for (const m of continuation.slice(0, plies)) {
    try { line.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] }); } catch { break; }
  }
  const balanceAfterLine = materialBalance(line.fen(), mover) - d0;

  // Mate in the line is fine: sacrifices for mate are still sacrifices.
  const isSacrifice = offered >= 2 && balanceAfterLine <= 0 && !(move.captured && PIECE_VALUE[move.captured] >= worst);
  return { isSacrifice, offered: Math.max(0, offered), squares, balanceAfterLine };

  function none(): SacrificeInfo { return { isSacrifice: false, offered: 0, squares: [], balanceAfterLine: 0 }; }
}
