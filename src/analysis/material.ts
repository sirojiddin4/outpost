import { Chess, type Square, type PieceSymbol } from 'chess.js';
import type { Color } from '../pgn/types';

export const PIECE_VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

const side = (c: Color) => (c === 'white' ? 'w' : 'b');

/** Material of `pov` minus the opponent's, in pawn units. */
export function materialBalance(fen: string, pov: Color): number {
  const board = new Chess(fen).board();
  let s = 0;
  for (const row of board) for (const p of row) if (p) s += (p.color === side(pov) ? 1 : -1) * PIECE_VALUE[p.type];
  return s;
}

/** Counts of non-pawn, non-king pieces (both sides) — used for phase detection. */
export function pieceCounts(fen: string) {
  const board = new Chess(fen).board();
  let majorsMinors = 0, queens = 0, nonPawnMaterial = 0;
  const backRank = { white: 0, black: 0 };
  board.forEach((row, r) =>
    row.forEach((p) => {
      if (!p) return;
      if (p.type !== 'p' && p.type !== 'k') { majorsMinors++; nonPawnMaterial += PIECE_VALUE[p.type]; }
      if (p.type === 'q') queens++;
      if (r === 7 && p.color === 'w') backRank.white++;
      if (r === 0 && p.color === 'b') backRank.black++;
    }),
  );
  return { majorsMinors, queens, nonPawnMaterial, backRank };
}

/**
 * Static exchange evaluation: material `attackerColor` nets by starting a capture sequence on `square`,
 * each side always recapturing with its least valuable attacker (no x-rays; pins ignored).
 * Returns 0 when there is no attacker.
 */
export function see(fen: string, square: Square, attackerColor: Color): number {
  const g = new Chess(fen);
  const target = g.get(square);
  if (!target) return 0;
  // Make it the attacker's turn so chess.js can generate the captures.
  const gains: number[] = [];
  let pieceOnSquare = PIECE_VALUE[target.type];
  let turn: Color = attackerColor;
  let board = forceTurn(fen, turn);
  for (let depth = 0; depth < 32; depth++) {
    const captures = board.moves({ verbose: true }).filter((m) => m.to === square);
    if (!captures.length) break;
    captures.sort((a, b) => PIECE_VALUE[a.piece] - PIECE_VALUE[b.piece]);
    const cap = captures[0]!;
    gains.push(pieceOnSquare);
    pieceOnSquare = cap.piece === 'k' ? 1000 : PIECE_VALUE[cap.piece];
    board.move(cap);
    turn = turn === 'white' ? 'black' : 'white';
    const next = forceTurnOrNull(board.fen(), turn);
    if (!next) break;
    board = next;
  }
  // Negamax the swap list: each side may stop capturing.
  let value = 0;
  for (let i = gains.length - 1; i >= 0; i--) value = Math.max(0, gains[i]! - value);
  return value;
}

function forceTurn(fen: string, turn: Color): Chess {
  return forceTurnOrNull(fen, turn) ?? new Chess(fen);
}

/** Same position with `turn` to move (en passant cleared). Null if illegal (side not to move in check). */
export function forceTurnOrNull(fen: string, turn: Color): Chess | null {
  const parts = fen.split(' ');
  parts[1] = side(turn);
  parts[3] = '-';
  try {
    return new Chess(parts.join(' '));
  } catch {
    return null;
  }
}
