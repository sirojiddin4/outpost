/**
 * Tactic and positional detectors (ARCHITECTURE §7). Each detector looks at a concrete board line
 * (the played move + the engine's continuation, or the engine's best line) and only reports a fact
 * that is true on those boards. Every fact carries `evidence`: UCI moves from the position before the
 * analysed move that, replayed, reach the position proving it.
 */
import { Chess, type Move, type PieceSymbol } from 'chess.js';
import type { EngineScore } from '../engine/types';
import type { Color } from '../pgn/types';
import {
  PIECE_NAME, attackersOf, attacksFrom, balance, direction, firstTwo, other, parseFen, see, slideDirs, sqIdx, sqName, VALUE,
  fileOf, rankOf, kingSquare, type Grid, type Side,
} from './geometry';

export type FactKind =
  | 'mateAllowed' | 'mateMissed' | 'mate' | 'backRank'
  | 'fork' | 'pin' | 'skewer' | 'discovered' | 'trapped' | 'overload' | 'deflection'
  | 'hanging' | 'materialSwing' | 'promotion' | 'sacSound' | 'sacUnsound'
  | 'kingSafety' | 'development' | 'pawnStructure' | 'rookActivity' | 'engineLine';

export interface FactPiece { sq: string; type: PieceSymbol; color: Color }

export interface CoachFact {
  kind: FactKind;
  /** Who benefits. */
  side: Color;
  /** Which line it happens in: after the played move, or along the engine's best move. */
  where: 'played' | 'best';
  /** Index of the key move in that line (0 = the played move / the best move). */
  atPly: number;
  /** Squares involved; the first is the acting piece when there is one. */
  squares: string[];
  pieces: FactPiece[];
  /** Material at stake in pawn units, or mate distance for mate facts. */
  value?: number;
  /** Detail used by templates (e.g. 'absolute' pin, 'check' discovery, 'castling' king safety). */
  detail?: string;
  /** Immediate reply in the played engine line. */
  replyIdea?: string;
  /** UCI moves from the analysed move's fenBefore. For 'played' facts it starts with the played move. */
  evidence: string[];
}

export interface FactInput {
  fenBefore: string;
  player: Color;
  playedUci: string;
  /** Engine continuation after the played move (opponent moves first). */
  playedContinuation: string[];
  /** The game's previous move, if it was a capture (for recapture checks). */
  prevCapture?: { to: string; captured: PieceSymbol } | null;
  /** Engine best line from fenBefore. */
  bestLine: string[];
  scoreBefore: EngineScore;
  scoreAfter: EngineScore;
  phase: 'opening' | 'middlegame' | 'endgame';
  ply: number;
  isSacrifice: boolean;
  loss: number;
  classification: string;
}

const MAX_PLIES = 8;
const toColor = (s: Side): Color => (s === 'w' ? 'white' : 'black');
const toSide = (c: Color): Side => (c === 'white' ? 'w' : 'b');

export interface Line {
  where: 'played' | 'best';
  /** Capture made by the move before this line started (the game's previous move), if any. */
  prevCapture: { to: string; captured: PieceSymbol } | null;
  uci: string[];
  moves: Move[];
  fens: string[];
  grids: Grid[];
}

/** Explain a move on a replayed line. Keep every named target for the prose audit. */
function moveIdea(line: Line, ply = 0): Pick<CoachFact, 'detail' | 'squares'> {
  const m = line.moves[ply];
  const squares: string[] = [];
  if (!m) return { squares };
  const before = line.grids[ply]!, after = line.grids[ply + 1]!;
  const from = sqIdx(m.from), to = sqIdx(m.to), enemy = other(m.color);
  const piece = PIECE_NAME[m.piece];
  const name = (i: number) => {
    squares.push(sqName(i));
    return sqName(i);
  };
  const idea = (detail: string) => ({ detail, squares });
  if (m.san.endsWith('#')) return idea('is checkmate. The king has no legal escape.');
  if (m.isKingsideCastle() || m.isQueensideCastle()) {
    const rook = (m.isKingsideCastle() ? 'f' : 'd') + m.to[1];
    return idea(`gets the king out of the centre and brings the rook to ${name(sqIdx(rook))}.`);
  }
  if (m.promotion) return idea(`turns the pawn into a ${PIECE_NAME[m.promotion]}.`);
  if (m.piece === 'p' && m.to[1] === (m.color === 'w' ? '7' : '2'))
    return idea('brings the pawn one step from promotion. Can the other side stop it?');
  const old = attacksFrom(before, from);
  const fresh = attacksFrom(after, to).filter(i => !old.includes(i));
  const targets = fresh.filter(i => after[i]?.color === enemy && after[i]!.type !== 'k')
    .sort((a, b) => VALUE[after[b]!.type] - VALUE[after[a]!.type]);
  const develops = 'nb'.includes(m.piece) && m.from[1] === (m.color === 'w' ? '1' : '8');
  const lead = m.captured
    ? `${(ply ? line.moves[ply - 1]?.captured && line.moves[ply - 1]?.to === m.to : line.prevCapture?.to === m.to) ? 'recaptures' : 'takes'} the ${PIECE_NAME[m.captured]}`
    : develops ? `develops the ${piece}` : '';
  if (m.san.endsWith('+')) return idea(lead ? `${lead} with check.` : 'gives check, so the king has to be protected first.');
  if (targets.length) {
    const t = targets[0]!;
    if (!lead && after[t]!.type !== 'p')
      return idea(`puts pressure on the ${PIECE_NAME[after[t]!.type]} on ${name(t)} with the ${piece}.`);
    return idea(`${lead ? lead + ' and ' : ''}attacks the ${PIECE_NAME[after[t]!.type]} on ${name(t)}.`);
  }
  const guards = fresh.find(i => after[i]?.color === m.color && after[i]!.type !== 'k' && attackersOf(after, i, enemy).length);
  if (guards !== undefined) return idea(`${lead ? lead + ' and ' : ''}helps defend the ${PIECE_NAME[after[guards]!.type]} on ${name(guards)}.`);
  if (lead && m.captured) return idea(`${lead} on ${m.to}.`);
  const centre = fresh.filter(i => ['d4', 'd5', 'e4', 'e5'].includes(sqName(i)));
  if (centre.length) {
    const opens = m.piece === 'p' ? attackersOf(before, from, m.color).find(i => before[i]?.type === 'b') : undefined;
    const start = opens !== undefined ? `opens the diagonal for the bishop on ${name(opens)} and ` : lead ? lead + ' and ' : '';
    if (!start) return idea(`gives the ${piece} more influence in the centre by covering ${centre.map(name).join(' and ')}.`);
    return idea(`${start}controls ${centre.map(name).join(' and ')}.`);
  }
  if (attackersOf(before, from, enemy).length && !attackersOf(after, to, enemy).length)
    return idea(`moves the ${piece} out of attack. No enemy piece attacks ${m.to}.`);
  const support = fresh.find(i => after[i]?.color === m.color && after[i]!.type !== 'k');
  if (support !== undefined) return idea(`${lead ? lead + ' and ' : ''}supports the ${PIECE_NAME[after[support]!.type]} on ${name(support)}.`);
  if (m.piece === 'p' && fresh.length) return idea(`claims space on the ${m.to[0]! < 'e' ? 'queenside' : 'kingside'} by controlling ${fresh.map(name).join(' and ')}.`);
  const space = fresh.filter(i => !after[i]).sort((a,b) => m.color === 'w' ? b-a : a-b);
  if (space.length) return idea(`${lead || 'moves the ' + piece} to ${m.to}, covering ${space.slice(0, 2).map(name).join(' and ')}.`);
  return idea(`brings the ${piece} from ${m.from} to ${m.to}.`);
}

/** Replays a UCI line; stops (without throwing) at the first illegal move. */
export function buildLine(where: Line['where'], fen: string, uci: string[], prevCapture: Line['prevCapture'] = null): Line {
  const g = new Chess(fen);
  const line: Line = { where, prevCapture, uci: [], moves: [], fens: [fen], grids: [parseFen(fen).grid] };
  for (const u of uci.slice(0, MAX_PLIES)) {
    let m: Move;
    try { m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; }
    line.uci.push(u); line.moves.push(m);
    const f = g.fen();
    line.fens.push(f); line.grids.push(parseFen(f).grid);
  }
  return line;
}

const isCheck = (m: Move) => m.san.includes('+') || m.san.includes('#');

/**
 * Material `side` gains from before move `from` until the line settles (the next move is not a capture
 * and nobody is in check), within the line. Returns the gain and the index reached.
 */
export function settledGain(line: Line, from: number, side: Side, minPlies = 1): { gain: number; end: number } {
  const start = balance(line.grids[from]!, side);
  let end = line.moves.length;
  for (let k = Math.min(from + minPlies, line.moves.length); k <= line.moves.length; k++) {
    const next = line.moves[k];
    if (!next || (!next.captured && !isCheck(line.moves[k - 1]!))) { end = k; break; }
  }
  return { gain: balance(line.grids[end]!, side) - start, end };
}

/** True if `side` captures a piece on `sq` (or of `type`) between indices from..to (inclusive). */
function capturesOn(line: Line, side: Side, sq: string, from: number, to: number): number {
  for (let k = from; k <= Math.min(to, line.moves.length - 1); k++) {
    const m = line.moves[k]!;
    if (m.color === side && m.captured && m.to === sq) return k;
  }
  return -1;
}

const piece = (grid: Grid, i: number): FactPiece => ({ sq: sqName(i), type: grid[i]!.type, color: toColor(grid[i]!.color) });

// ---------------------------------------------------------------- tactical detectors

export function detectFork(line: Line, i: number): CoachFact | null {
  const m = line.moves[i]; if (!m) return null;
  const S = m.color, grid = line.grids[i + 1]!, at = sqIdx(m.to), me = grid[at]!;
  const targets = attacksFrom(grid, at).filter((j) => {
    const t = grid[j];
    if (!t || t.color === S) return false;
    if (t.type === 'k') return true;
    return t.type !== 'p' && (VALUE[t.type] > VALUE[me.type] || see(grid, j, S) > 0);
  });
  if (targets.length < 2) return null;
  const { gain, end } = settledGain(line, i, S, 3);
  const won = line.moves.slice(i + 1, end).some((x) => x.color === S && x.captured && targets.some((j) => grid[j]!.type === x.captured));
  const mates = new Chess(line.fens[line.moves.length]!).isCheckmate();
  if (!(gain >= 2 && won) && !mates) return null;
  return {
    kind: 'fork', side: toColor(S), where: line.where, atPly: i, squares: [m.to, ...targets.map(sqName)],
    pieces: [piece(grid, at), ...targets.map((j) => piece(grid, j))], value: Math.max(gain, 0), evidence: line.uci.slice(0, Math.max(end, i + 1)),
  };
}

interface PinShape { slider: number; front: number; back: number }

function pinShapes(grid: Grid, S: Side): PinShape[] {
  const out: PinShape[] = [];
  grid.forEach((p, s) => {
    if (!p || p.color !== S) return;
    for (const [df, dr] of slideDirs(p.type)) {
      const hits = firstTwo(grid, s, df, dr);
      if (hits.length < 2) continue;
      const [a, b] = hits as [number, number];
      if (grid[a]!.color !== S && grid[b]!.color !== S) out.push({ slider: s, front: a, back: b });
    }
  });
  return out;
}
const shapeKey = (g: Grid, x: PinShape) => `${sqName(x.front)}${g[x.front]!.type}>${sqName(x.back)}${g[x.back]!.type}`;

/** Pin (front piece worth less than the one behind) or skewer (front worth more), newly created by move i. */
export function detectPinSkewer(line: Line, i: number): CoachFact[] {
  const m = line.moves[i]; if (!m) return [];
  const S = m.color, before = line.grids[i]!, grid = line.grids[i + 1]!;
  const old = new Set(pinShapes(before, S).map((x) => shapeKey(before, x)));
  const out: CoachFact[] = [];
  for (const x of pinShapes(grid, S)) {
    if (old.has(shapeKey(grid, x))) continue;
    const F = grid[x.front]!, B = grid[x.back]!;
    const ev = (k: number) => line.uci.slice(0, Math.max(k + 1, i + 1));
    if (F.type !== 'k' && (B.type === 'k' || VALUE[B.type] > VALUE[F.type])) {
      const absolute = B.type === 'k';
      const cap = Math.max(capturesOn(line, S, sqName(x.front), i + 1, i + 5), capturesOn(line, S, sqName(x.back), i + 1, i + 5));
      if (!(absolute && VALUE[F.type] >= 3) && cap < 0) continue;
      if (!absolute && VALUE[B.type] < 5) continue;
      out.push({
        kind: 'pin', side: toColor(S), where: line.where, atPly: i, detail: absolute ? 'absolute' : 'relative',
        squares: [sqName(x.slider), sqName(x.front), sqName(x.back)], pieces: [piece(grid, x.slider), piece(grid, x.front), piece(grid, x.back)],
        evidence: ev(cap >= 0 ? cap : i),
      });
    } else if ((F.type === 'k' || VALUE[F.type] > VALUE[B.type]) && VALUE[B.type] >= 3 && B.type !== 'k') {
      const cap = capturesOn(line, S, sqName(x.back), i + 1, i + 5);
      if (cap < 0) continue;
      out.push({
        kind: 'skewer', side: toColor(S), where: line.where, atPly: i, squares: [sqName(x.slider), sqName(x.front), sqName(x.back)],
        pieces: [piece(grid, x.slider), piece(grid, x.front), piece(grid, x.back)], value: VALUE[B.type], evidence: ev(cap),
      });
    }
  }
  return out;
}

/** A move that opens a line for another piece onto a king (discovered check) or a piece that is then won. */
export function detectDiscovered(line: Line, i: number): CoachFact | null {
  const m = line.moves[i]; if (!m || m.flags.includes('k') || m.flags.includes('q')) return null;
  const S = m.color, before = line.grids[i]!, grid = line.grids[i + 1]!, from = sqIdx(m.from), to = sqIdx(m.to);
  for (let s = 0; s < 64; s++) {
    const p = grid[s];
    if (!p || p.color !== S || s === to || !['b', 'r', 'q'].includes(p.type)) continue;
    const d = direction(s, from);
    if (!d || !slideDirs(p.type).some(([a, b]) => a === d[0] && b === d[1])) continue;
    if (firstTwo(before, s, d[0], d[1])[0] !== from) continue;
    const hit = firstTwo(grid, s, d[0], d[1])[0];
    if (hit == null || grid[hit]!.color === S) continue;
    const T = grid[hit]!;
    if (T.type === 'k') {
      return { kind: 'discovered', detail: 'check', side: toColor(S), where: line.where, atPly: i, squares: [sqName(s), m.from, sqName(hit)],
        pieces: [piece(grid, s), piece(grid, to), piece(grid, hit)], evidence: line.uci.slice(0, i + 1) };
    }
    if (VALUE[T.type] < 3) continue;
    const cap = capturesOn(line, S, sqName(hit), i + 1, i + 3);
    if (cap < 0) continue;
    return { kind: 'discovered', detail: 'attack', side: toColor(S), where: line.where, atPly: i, squares: [sqName(s), m.from, sqName(hit)],
      pieces: [piece(grid, s), piece(grid, to), piece(grid, hit)], value: VALUE[T.type], evidence: line.uci.slice(0, cap + 1) };
  }
  return null;
}

/** A capture that wins material because the piece was undefended or insufficiently defended. */
export function detectHanging(line: Line, i: number): CoachFact | null {
  const m = line.moves[i]; if (!m?.captured || m.flags.includes('e')) return null;
  const S = m.color, before = line.grids[i]!, t = sqIdx(m.to);
  // A recapture that only completes an even trade is not "winning a loose piece".
  const prev = i > 0 ? (line.moves[i - 1]!.captured ? { to: line.moves[i - 1]!.to, captured: line.moves[i - 1]!.captured! } : null) : line.prevCapture;
  if (prev && prev.to === m.to && VALUE[m.captured as PieceSymbol] - VALUE[prev.captured] < 2) return null;
  const gainSee = see(before, t, S);
  if (gainSee < 2) return null;
  const { gain, end } = settledGain(line, i, S);
  if (gain < 2) return null;
  const defended = attackersOf(before, t, other(S)).length > 0;
  return {
    kind: 'hanging', side: toColor(S), where: line.where, atPly: i, detail: defended ? 'underdefended' : 'undefended',
    squares: [m.from, m.to], pieces: [piece(before, sqIdx(m.from)), piece(before, t)], value: gain, evidence: line.uci.slice(0, Math.max(end, i + 1)),
  };
}

/** After move i, an enemy piece worth ≥ 3 is attacked and every move it has loses it; the line then wins it. */
export function detectTrapped(line: Line, i: number): CoachFact | null {
  const m = line.moves[i]; if (!m) return null;
  const S = m.color, grid = line.grids[i + 1]!, fen = line.fens[i + 1]!;
  const g = new Chess(fen);
  if (g.inCheck()) return null;
  for (let s = 0; s < 64; s++) {
    const p = grid[s];
    if (!p || p.color === S || !['n', 'b', 'r', 'q'].includes(p.type)) continue;
    if (!attackersOf(grid, s, S).length || see(grid, s, S) <= 0) continue;
    const escapes = g.moves({ square: sqName(s) as never, verbose: true });
    if (!escapes.length) continue; // pinned or blocked in: that is a pin, not a trapped piece
    const safe = escapes.some((e) => {
      const gg = grid.slice(); const tj = sqIdx(e.to);
      const won = e.captured ? VALUE[e.captured as PieceSymbol] : 0;
      gg[tj] = gg[s]!; gg[s] = null;
      return see(gg, tj, S) - won < 1;
    });
    if (safe) continue;
    // The line must actually win it: captured where it stands, or on the square it flees to.
    const flee = line.moves.findIndex((x, j) => j > i && x.color !== S && x.from === sqName(s));
    let k = capturesOn(line, S, sqName(s), i + 1, flee >= 0 ? flee - 1 : i + 5);
    if (k < 0 && flee >= 0) k = capturesOn(line, S, line.moves[flee]!.to, flee + 1, i + 5);
    if (k < 0) continue;
    return { kind: 'trapped', side: toColor(S), where: line.where, atPly: i, squares: [sqName(s)], pieces: [piece(grid, s)],
      value: VALUE[p.type], evidence: line.uci.slice(0, k + 1) };
  }
  return null;
}

/** A forcing move drags a defender away, and the next move uses the square it guarded. */
export function detectDeflection(line: Line, i: number): CoachFact | null {
  const a = line.moves[i], b = line.moves[i + 1], c = line.moves[i + 2];
  if (!a || !b || !c || !(a.captured || isCheck(a))) return null;
  const S = a.color, g0 = line.grids[i]!, g1 = line.grids[i + 1]!;
  const D = sqIdx(b.from), T = sqIdx(c.to);
  if (c.color !== S || b.to === c.to || !attacksFrom(g1, D).includes(T)) return null;
  if (!(c.captured || c.san.includes('#'))) return null;
  const mate = c.san.includes('#') || new Chess(line.fens[line.moves.length]!).isCheckmate();
  const { gain, end } = settledGain(line, i, S);
  if (!mate && gain < 2) return null;
  const defenders = (sq: number) => attackersOf(g0, sq, other(S));
  const overload = defenders(sqIdx(a.to)).length === 1 && defenders(sqIdx(a.to))[0] === D && defenders(T).length === 1 && defenders(T)[0] === D;
  return {
    kind: overload ? 'overload' : 'deflection', side: toColor(S), where: line.where, atPly: i,
    squares: [b.from, a.to, c.to], pieces: [piece(g1, D)], value: mate ? undefined : gain,
    evidence: line.uci.slice(0, Math.max(end, i + 3)), detail: mate ? 'mate' : undefined,
  };
}

export function detectPromotion(line: Line, i: number): CoachFact | null {
  const m = line.moves[i];
  if (!m?.promotion) return null;
  return { kind: 'promotion', detail: PIECE_NAME[m.promotion], side: toColor(m.color), where: line.where, atPly: i, squares: [m.from, m.to],
    pieces: [{ sq: m.from, type: 'p', color: toColor(m.color) }], evidence: line.uci.slice(0, i + 1) };
}

/** If the line ends in checkmate, a back-rank mate fact (or null when it is another kind of mate). */
export function detectBackRank(line: Line): CoachFact | null {
  const n = line.moves.length; if (!n) return null;
  const last = line.moves[n - 1]!, grid = line.grids[n]!;
  if (!new Chess(line.fens[n]!).isCheckmate()) return null;
  const loser = other(last.color);
  const k = kingSquare(grid, loser), home = loser === 'w' ? 0 : 7;
  if (rankOf(k) !== home || !['r', 'q'].includes(last.piece) || rankOf(sqIdx(last.to)) !== home) return null;
  return { kind: 'backRank', side: toColor(last.color), where: line.where, atPly: n - 1, squares: [last.to, sqName(k)],
    pieces: [piece(grid, sqIdx(last.to)), piece(grid, k)], evidence: line.uci.slice() };
}

/**
 * A check that forces the king to step aside while it could still castle: the king loses its castling rights.
 * Looks at the attacker's checks from index `from` within the first 6 plies.
 */
export function detectKingDriven(line: Line, from: number): CoachFact | null {
  for (let k = from; k < Math.min(line.moves.length - 1, 6); k++) {
    const chk = line.moves[k]!, reply = line.moves[k + 1]!;
    if (!isCheck(chk) || reply.piece !== 'k' || reply.flags.includes('k') || reply.flags.includes('q')) continue;
    const rights = line.fens[k + 1]!.split(' ')[2] ?? '-';
    if (!(reply.color === 'w' ? /[KQ]/ : /[kq]/).test(rights)) continue;
    return { kind: 'kingSafety', detail: 'driven', side: toColor(chk.color), where: line.where, atPly: k, squares: [reply.from, reply.to],
      pieces: [{ sq: reply.to, type: 'k', color: toColor(reply.color) }], evidence: line.uci.slice(0, k + 2) };
  }
  return null;
}

// ---------------------------------------------------------------- positional detectors (played move only)

function pawnFiles(grid: Grid, S: Side): number[] {
  const files = new Array(8).fill(0);
  grid.forEach((p, i) => { if (p?.type === 'p' && p.color === S) files[fileOf(i)]++; });
  return files;
}
function structure(grid: Grid, S: Side) {
  const f = pawnFiles(grid, S);
  const doubledFiles = f.map((n, k) => (n > 1 ? k : -1)).filter((k) => k >= 0);
  const isolatedFiles = f.map((n, k) => (n > 0 && !(f[k - 1] ?? 0) && !(f[k + 1] ?? 0) ? k : -1)).filter((k) => k >= 0);
  return { doubledFiles, isolatedFiles };
}

export function detectPositional(line: Line, input: FactInput): CoachFact[] {
  const m = line.moves[0]; if (!m) return [];
  const S = m.color, before = line.grids[0]!, after = line.grids[1]!;
  const out: CoachFact[] = [];
  const base = { side: toColor(S), where: 'played' as const, atPly: 0, evidence: [line.uci[0]!] };
  const castleRights = input.fenBefore.split(' ')[2] ?? '-';
  const mine = S === 'w' ? /[KQ]/ : /[kq]/;

  if (m.piece === 'k' && !m.flags.includes('k') && !m.flags.includes('q') && mine.test(castleRights) && input.phase !== 'endgame') {
    out.push({ ...base, kind: 'kingSafety', detail: 'castling', squares: [m.from, m.to], pieces: [{ sq: m.to, type: 'k', color: toColor(S) }] });
  }
  const k = kingSquare(before, S), home = S === 'w' ? 0 : 7;
  if (m.piece === 'p' && rankOf(k) === home && (fileOf(k) >= 5 || fileOf(k) <= 2) && Math.abs(fileOf(sqIdx(m.from)) - fileOf(k)) <= 1
    && rankOf(sqIdx(m.from)) === home + (S === 'w' ? 1 : -1) && input.phase !== 'endgame' && !m.captured) {
    out.push({ ...base, kind: 'kingSafety', detail: 'shield', squares: [m.from, m.to, sqName(k)], pieces: [{ sq: m.to, type: 'p', color: toColor(S) }] });
  }
  if (m.piece === 'q' && input.phase === 'opening' && input.ply <= 16) {
    const homeMinors = (S === 'w' ? ['b1', 'g1', 'c1', 'f1'] : ['b8', 'g8', 'c8', 'f8'])
      .filter((s) => { const p = before[sqIdx(s)]; return p && p.color === S && (p.type === 'n' || p.type === 'b'); });
    if (homeMinors.length >= 2) out.push({ ...base, kind: 'development', detail: 'queen', squares: [m.to, ...homeMinors], pieces: [] , value: homeMinors.length });
  }
  const sb = structure(before, S), sa = structure(after, S);
  const newIso = sa.isolatedFiles.filter((f) => !sb.isolatedFiles.includes(f));
  const newDbl = sa.doubledFiles.filter((f) => !sb.doubledFiles.includes(f));
  if (newIso.length || newDbl.length) {
    out.push({ ...base, kind: 'pawnStructure', detail: newDbl.length ? 'doubled' : 'isolated',
      squares: (newDbl.length ? newDbl : newIso).map((f) => String.fromCharCode(97 + f)), pieces: [] });
  }
  if (m.piece === 'r') {
    const f = fileOf(sqIdx(m.to));
    const own = after.some((p, i) => p?.type === 'p' && p.color === S && fileOf(i) === f);
    const theirs = after.some((p, i) => p?.type === 'p' && p.color !== S && fileOf(i) === f);
    const seventh = rankOf(sqIdx(m.to)) === (S === 'w' ? 6 : 1);
    if (seventh || (!own && fileOf(sqIdx(m.from)) !== f)) {
      out.push({ ...base, kind: 'rookActivity', detail: seventh ? 'seventh' : theirs ? 'semi-open' : 'open', squares: [m.to], pieces: [] });
    }
  }
  return out;
}

// ---------------------------------------------------------------- driver

/** Mate distance for `c` (positive = c mates, 0 = the position is already mate) or null. */
function mateFor(s: EngineScore, c: Color): number | null {
  if (s.mate == null) return null;
  if (s.mate === 0) return 0;
  return c === 'white' ? s.mate : -s.mate;
}

const PRIORITY: Record<FactKind, number> = {
  mateAllowed: 100, mateMissed: 98, mate: 96, backRank: 94, sacSound: 90, sacUnsound: 89,
  fork: 80, skewer: 78, discovered: 77, pin: 76, trapped: 75, overload: 74, deflection: 73, hanging: 70,
  promotion: 65, materialSwing: 60, kingSafety: 40, development: 35, pawnStructure: 32, rookActivity: 30, engineLine: 0,
};
export const factPriority = (f: CoachFact) => PRIORITY[f.kind] + (f.detail === 'driven' ? 25 : 0) + (f.value ? Math.min(f.value, 9) / 10 : 0);

function tacticsOn(line: Line, maxStart: number): CoachFact[] {
  const out: CoachFact[] = [];
  for (let i = 0; i < Math.min(line.moves.length, maxStart); i++) {
    const add = (f: CoachFact | null) => { if (f) out.push(f); };
    add(detectFork(line, i));
    out.push(...detectPinSkewer(line, i));
    add(detectDiscovered(line, i));
    add(detectTrapped(line, i));
    add(detectDeflection(line, i));
    add(detectHanging(line, i));
    add(detectPromotion(line, i));
  }
  return out;
}

/** All facts for one move, most important first. Deterministic. */
export function detectFacts(input: FactInput): CoachFact[] {
  const S = toSide(input.player);
  const pc = input.prevCapture ?? null;
  const played = buildLine('played', input.fenBefore, [input.playedUci, ...input.playedContinuation], pc);
  const bestDiffers = input.bestLine[0] !== input.playedUci;
  const best = bestDiffers ? buildLine('best', input.fenBefore, input.bestLine, pc) : null;
  const facts: CoachFact[] = [];

  // Mates (engine scores, with the line as evidence).
  const mBefore = mateFor(input.scoreBefore, input.player), mAfter = mateFor(input.scoreAfter, input.player);
  if (mAfter != null && mAfter < 0 && !(mBefore != null && mBefore < 0)) {
    facts.push({ kind: 'mateAllowed', side: toColor(other(S)), where: 'played', atPly: 1, squares: [], pieces: [], value: Math.abs(mAfter), evidence: played.uci.slice() });
  }
  if (bestDiffers && best && mBefore != null && mBefore > 0 && mBefore <= 6 && !(mAfter != null && mAfter > 0)) {
    facts.push({ kind: 'mateMissed', side: input.player, where: 'best', atPly: 0, squares: [], pieces: [], value: mBefore, evidence: best.uci.slice() });
  }
  if (mAfter != null && (mAfter > 0 || (mAfter === 0 && played.moves[0]?.san.includes('#')))) {
    facts.push({ kind: 'mate', side: input.player, where: 'played', atPly: 0, squares: [], pieces: [], value: mAfter, evidence: played.uci.slice() });
  }
  for (const l of [played, best]) { const br = l && detectBackRank(l); if (br) facts.push(br); }

  if (input.isSacrifice) {
    const sound = ['brilliant', 'great', 'best', 'excellent', 'good'].includes(input.classification);
    const t = played.moves[0]!;
    facts.push({ kind: sound ? 'sacSound' : 'sacUnsound', side: sound ? input.player : toColor(other(S)), where: 'played', atPly: 0,
      squares: [t.from, t.to], pieces: [{ sq: t.to, type: t.piece, color: input.player }], evidence: played.uci.slice(0, 4) });
  }

  facts.push(...tacticsOn(played, 4));
  if (best) facts.push(...tacticsOn(best, 3));
  for (const [l, from, side] of [[played, 1, other(S)], [best, 0, S]] as const) {
    if (!l) continue;
    const d = detectKingDriven(l, from);
    if (d && d.side === toColor(side)) facts.push(d);
  }

  // Net material swings when no specific tactic explains them.
  // Net material from the start of the line. When the line opens by recapturing on the square of the game's
  // previous capture, that capture is counted too, so completing a trade is not reported as winning material.
  const swing = (l: Line, side: Side, textFrom: number, minPlies: number) => {
    if (textFrom >= l.moves.length) return;
    let { gain, end } = settledGain(l, 0, side, minPlies);
    const pc = l.prevCapture, first = l.moves[0];
    if (pc && first && first.to === pc.to) gain += (first.color === side ? -1 : 1) * VALUE[pc.captured];
    if (gain >= 2) facts.push({ kind: 'materialSwing', side: toColor(side), where: l.where, atPly: textFrom, squares: [], pieces: [], value: gain, evidence: l.uci.slice(0, end) });
  };
  swing(played, S, 0, 1);
  swing(played, other(S), 1, 2);
  if (best) swing(best, S, 0, 1);

  facts.push(...detectPositional(played, input));

  if (best) facts.push({ kind: 'engineLine', side: input.player, where: 'best', atPly: 0, ...moveIdea(best), pieces: [], evidence: best.uci.slice(0, 4) });
  const first = moveIdea(played), reply = moveIdea(played, 1);
  facts.push({ kind: 'engineLine', side: input.player, where: 'played', atPly: 0, detail: first.detail, replyIdea: reply.detail,
    squares: [...first.squares, ...reply.squares], pieces: [], evidence: played.uci.slice(0, 4) });

  // De-duplicate (same kind/side/line/squares) and sort.
  const seen = new Set<string>();
  return facts
    .filter((f) => { const k = `${f.kind}|${f.side}|${f.where}|${f.atPly}|${f.squares.join()}`; if (seen.has(k)) return false; seen.add(k); return true; })
    .sort((a, b) => factPriority(b) - factPriority(a) || a.atPly - b.atPly);
}

