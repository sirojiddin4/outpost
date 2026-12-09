/**
 * Small, fast board geometry used by the tactic detectors: attack maps, ray scans and a static
 * exchange evaluator. Squares are indices 0..63 with a1 = 0, h1 = 7, a8 = 56.
 * Legality (pins, checks) is NOT modelled here; detectors that need it replay moves with chess.js.
 */
import type { PieceSymbol } from 'chess.js';

export type Side = 'w' | 'b';
export interface Pc { type: PieceSymbol; color: Side }
export type Grid = (Pc | null)[];

export const VALUE: Record<PieceSymbol, number> = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
export const PIECE_NAME: Record<PieceSymbol, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

export const fileOf = (i: number) => i & 7;
export const rankOf = (i: number) => i >> 3;
export const sqName = (i: number) => String.fromCharCode(97 + fileOf(i)) + String(rankOf(i) + 1);
export const sqIdx = (s: string) => (s.charCodeAt(0) - 97) + (Number(s[1]) - 1) * 8;
export const other = (c: Side): Side => (c === 'w' ? 'b' : 'w');

export function parseFen(fen: string): { grid: Grid; turn: Side } {
  const [placement, turn] = fen.split(' ');
  const grid: Grid = new Array(64).fill(null);
  const rows = placement!.split('/');
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { f += Number(ch); continue; }
      const color: Side = ch === ch.toUpperCase() ? 'w' : 'b';
      grid[(7 - r) * 8 + f] = { type: ch.toLowerCase() as PieceSymbol, color };
      f++;
    }
  });
  return { grid, turn: (turn as Side) ?? 'w' };
}

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]] as const;
const KING = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;
export const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
export const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

const step = (i: number, df: number, dr: number): number => {
  const f = fileOf(i) + df, r = rankOf(i) + dr;
  return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f;
};

export function slideDirs(type: PieceSymbol): readonly (readonly [number, number])[] {
  return type === 'b' ? DIAG : type === 'r' ? ORTHO : type === 'q' ? [...ORTHO, ...DIAG] : [];
}

/** Squares the piece on `i` attacks (sliders stop at, and include, the first occupied square). */
export function attacksFrom(grid: Grid, i: number): number[] {
  const p = grid[i];
  if (!p) return [];
  const out: number[] = [];
  const add = (j: number) => { if (j >= 0) out.push(j); };
  switch (p.type) {
    case 'p': { const d = p.color === 'w' ? 1 : -1; add(step(i, -1, d)); add(step(i, 1, d)); break; }
    case 'n': KNIGHT.forEach(([f, r]) => add(step(i, f, r))); break;
    case 'k': KING.forEach(([f, r]) => add(step(i, f, r))); break;
    default:
      for (const [df, dr] of slideDirs(p.type)) {
        let j = step(i, df, dr);
        while (j >= 0) { out.push(j); if (grid[j]) break; j = step(j, df, dr); }
      }
  }
  return out;
}

/** Squares of `color` pieces that attack square `t`. */
export function attackersOf(grid: Grid, t: number, color: Side): number[] {
  const out: number[] = [];
  for (let i = 0; i < 64; i++) if (grid[i]?.color === color && attacksFrom(grid, i).includes(t)) out.push(i);
  return out;
}

/** Squares along a ray from `i` (exclusive) to the board edge. */
export function ray(i: number, df: number, dr: number): number[] {
  const out: number[] = [];
  let j = step(i, df, dr);
  while (j >= 0) { out.push(j); j = step(j, df, dr); }
  return out;
}

/** The first two occupied squares along a ray. */
export function firstTwo(grid: Grid, i: number, df: number, dr: number): [number, number] | [number] | [] {
  const hits: number[] = [];
  for (const j of ray(i, df, dr)) { if (grid[j]) { hits.push(j); if (hits.length === 2) break; } }
  return hits as [number, number];
}

/** Direction (df, dr) from a to b if they share a line or diagonal, else null. */
export function direction(a: number, b: number): [number, number] | null {
  const df = fileOf(b) - fileOf(a), dr = rankOf(b) - rankOf(a);
  if (a === b) return null;
  if (df === 0 || dr === 0 || Math.abs(df) === Math.abs(dr)) return [Math.sign(df), Math.sign(dr)];
  return null;
}

/**
 * Static exchange evaluation: material `by` nets from capturing on `t` (0 if it should not capture).
 * Least valuable attacker first; x-rays are found because attackers are recomputed after each capture.
 * A king may only capture last (when no enemy attacker remains). Pins are ignored.
 */
export function see(grid0: Grid, t: number, by: Side): number {
  const target = grid0[t];
  if (!target || target.color === by) return 0;
  const grid = grid0.slice();
  const gains: number[] = [];
  let onSquare = VALUE[target.type];
  let side = by;
  for (let d = 0; d < 32; d++) {
    const atk = attackersOf(grid, t, side).sort((a, b) => VALUE[grid[a]!.type] - VALUE[grid[b]!.type]);
    let from = atk[0];
    if (from == null) break;
    if (grid[from]!.type === 'k' && attackersOf(grid, t, other(side)).length) {
      from = atk[1];
      if (from == null || grid[from]!.type === 'k') break;
    }
    gains.push(onSquare);
    onSquare = VALUE[grid[from]!.type];
    grid[t] = grid[from]!;
    grid[from] = null;
    side = other(side);
  }
  let v = 0;
  for (let k = gains.length - 1; k >= 0; k--) v = Math.max(0, gains[k]! - v);
  return v;
}

/** Material of `pov` minus the opponent's (pawn units; kings excluded). */
export function balance(grid: Grid, pov: Side): number {
  let s = 0;
  for (const p of grid) if (p && p.type !== 'k') s += (p.color === pov ? 1 : -1) * VALUE[p.type];
  return s;
}

export function kingSquare(grid: Grid, c: Side): number {
  return grid.findIndex((p) => p?.type === 'k' && p.color === c);
}
