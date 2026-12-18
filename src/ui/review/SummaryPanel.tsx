import type { Review } from '../../analysis/review';
import type { Color, ParsedGame } from '../../pgn/types';
import { ClassIcon } from './ClassIcon';
import { CLASS_META, CLASS_ORDER } from './classMeta';

const fmt = (x: number | null, d = 1) => (x == null ? '—' : x.toFixed(d));

export function SummaryPanel({ review, game, userColor, onSeek, onStart }: {
  review: Review; game: ParsedGame; userColor: Color; onSeek: (ply: number) => void; onStart: () => void;
}) {
  const { white, black } = review.summary;
  // Left column = White, as on the board's player order is irrelevant here; user highlighted.
  const sides = [white, black];
  const label = (ply: number) => {
    const p = game.plies[ply - 1]!;
    return `${p.moveNumber}${p.color === 'white' ? '.' : '…'} ${p.san}`;
  };
  const moment = (ply: number) => {
    const m = review.moves[ply - 1]!;
    return (
      <button key={ply} type="button" className="moment" onClick={() => onSeek(ply)}>
        <ClassIcon c={m.classification} size={16} /> <span className="san">{label(ply)}</span>
      </button>
    );
  };
  return (
    <div className="summary-panel">
      <div className="duel">
        {sides.map((p) => (
          <div key={p.color} className={`duel-side ${p.color}${p.color === userColor ? ' me' : ''}`}>
            <div className="duel-name" title={p.name}>{p.name}</div>
            {p.rating != null && <div className="duel-sub">PGN rating · {p.rating}</div>}
            <div className="duel-acc">{fmt(p.accuracy)}</div>
            <div className="duel-sub">Accuracy</div>
          </div>
        ))}
      </div>

      <table className="cls-table">
        <tbody>
          {CLASS_ORDER.map((c) => (
            <tr key={c} className={white.counts[c] + black.counts[c] === 0 ? 'zero' : ''}>
              <td className="num" style={{ color: CLASS_META[c].color }}>{white.counts[c]}</td>
              <td className="mid"><ClassIcon c={c} size={18} /><span>{CLASS_META[c].label}</span></td>
              <td className="num" style={{ color: CLASS_META[c].color }}>{black.counts[c]}</td>
            </tr>
          ))}
          <tr className="sep"><td className="num">{white.moves}</td><td className="mid">Moves</td><td className="num">{black.moves}</td></tr>
          <tr><td className="num">{fmt(white.acpl, 0)}</td><td className="mid">Avg. centipawn loss</td><td className="num">{fmt(black.acpl, 0)}</td></tr>
          {(['opening', 'middlegame', 'endgame'] as const).map((ph) => (
            <tr key={ph}>
              <td className="num">{fmt(white.phaseAccuracy[ph])}</td>
              <td className="mid">{ph[0]!.toUpperCase() + ph.slice(1)}</td>
              <td className="num">{fmt(black.phaseAccuracy[ph])}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="moments">
        {review.summary.largestLosses[userColor].length > 0 && (
          <div><div className="moments-h">Your biggest slips</div><div className="moments-list">{review.summary.largestLosses[userColor].map(moment)}</div></div>
        )}
        {review.summary.strongestMoves[userColor].length > 0 && (
          <div><div className="moments-h">Your best moments</div><div className="moments-list">{review.summary.strongestMoves[userColor].map(moment)}</div></div>
        )}
        {review.summary.turningPoints.length > 0 && (
          <div><div className="moments-h">Turning points</div><div className="moments-list">{review.summary.turningPoints.slice(0, 6).map(moment)}</div></div>
        )}
      </div>

      <button type="button" className="btn btn-primary" onClick={onStart}>Start Review</button>
      <p className="fine">Accuracy uses Lichess’s published formula. Move labels are Outpost’s documented approximation, not Chess.com’s algorithm.</p>
    </div>
  );
}
