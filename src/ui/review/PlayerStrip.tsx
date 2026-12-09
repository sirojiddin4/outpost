import { Chess } from 'chess.js';
import type { Color } from '../../pgn/types';

const START: Record<string, number> = { p: 8, n: 2, b: 2, r: 2, q: 1 };
const VALUE: Record<string, number> = { p: 1, n: 3, b: 3, r: 5, q: 9 };
const ROLE: Record<string, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen' };

/** Pieces of `victim` colour missing from the board, plus each side's material. */
export function capturedInfo(fen: string) {
  const counts = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 } as Record<string, number>, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } as Record<string, number> };
  for (const row of new Chess(fen).board()) for (const p of row) if (p && p.type !== 'k') counts[p.color][p.type]!++;
  const missing = (c: 'w' | 'b') => Object.keys(START).flatMap((t) => Array(Math.max(0, START[t]! - counts[c][t]!)).fill(t) as string[]);
  const material = (c: 'w' | 'b') => Object.keys(VALUE).reduce((a, t) => a + counts[c][t]! * VALUE[t]!, 0);
  return { capturedByWhite: missing('b'), capturedByBlack: missing('w'), whiteMaterial: material('w'), blackMaterial: material('b') };
}

function fmtClock(s: number) {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(sec).padStart(2, '0')}` : `${m}:${String(sec).padStart(2, '0')}`;
}

export function PlayerStrip(props: {
  color: Color; name: string; rating: number | null; isUser: boolean; fen: string; clock: number | null; toMove: boolean;
}) {
  const info = capturedInfo(props.fen);
  const caps = props.color === 'white' ? info.capturedByWhite : info.capturedByBlack;
  const diff = props.color === 'white' ? info.whiteMaterial - info.blackMaterial : info.blackMaterial - info.whiteMaterial;
  const victim = props.color === 'white' ? 'black' : 'white';
  // Order captured pieces by value, grouped.
  const order = ['p', 'n', 'b', 'r', 'q'];
  const sorted = [...caps].sort((a, b) => order.indexOf(a) - order.indexOf(b));
  return (
    <div className={`player-strip ${props.color}`}>
      <span className={`avatar ${props.color}`} aria-hidden>{props.name.slice(0, 1).toUpperCase()}</span>
      <div className="ps-main">
        <div className="ps-name">
          <span className="ps-n">{props.name}</span>
          {props.rating != null && <span className="ps-r">({props.rating})</span>}
          {props.isUser && <span className="you small">YOU</span>}
        </div>
        <div className="cg-wrap captured" aria-label={`Captured: ${sorted.map((t) => ROLE[t]).join(', ') || 'nothing'}`}>
          {sorted.map((t, i) => (
            <piece key={i} className={`${ROLE[t]} ${victim}${i > 0 && sorted[i - 1] === t ? ' stack' : ''}`} />
          ))}
          {diff > 0 && <span className="ps-diff">+{diff}</span>}
        </div>
      </div>
      {props.clock != null && <span className={`ps-clock${props.toMove ? ' active' : ''}`}>{fmtClock(props.clock)}</span>}
    </div>
  );
}
