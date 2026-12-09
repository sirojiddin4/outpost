import type { EngineScore } from '../../engine/types';
import type { Color } from '../../pgn/types';
import { formatScore } from '../../analysis/scores';

/** White's share of the bar, 0..1 (a softened logistic so small edges stay visible). */
export function whiteShare(score: EngineScore | null): number {
  if (!score) return 0.5;
  if (score.mate != null) {
    if (score.mate === 0) return score.mated === 'white' ? 0 : 1;
    return score.mate > 0 ? 1 : 0;
  }
  const cp = Math.max(-1500, Math.min(1500, score.cp ?? 0));
  const s = 1 / (1 + Math.exp(-0.0045 * cp));
  return Math.max(0.04, Math.min(0.96, s));
}

export function EvalBar({ score, orientation, pending }: { score: EngineScore | null; orientation: Color; pending?: boolean }) {
  const share = whiteShare(score);
  const whiteAhead = share >= 0.5;
  const label = score ? formatScore(score).replace(/^[+−]/, '') : '';
  // Bottom of the bar belongs to the side at the bottom of the board.
  const bottomIsWhite = orientation === 'white';
  const bottomShare = bottomIsWhite ? share : 1 - share;
  const labelAtBottom = bottomIsWhite ? whiteAhead : !whiteAhead;
  return (
    <div className={`evalbar${bottomIsWhite ? '' : ' flipped'}${pending ? ' pending' : ''}`} role="meter" aria-label="Evaluation" aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={Math.round(share * 100)} aria-valuetext={score ? `Evaluation ${formatScore(score)}` : 'Not analysed yet'}>
      <div className={`evalbar-fill ${bottomIsWhite ? 'white' : 'black'}`} style={{ height: `${bottomShare * 100}%` }} />
      <div className="evalbar-mid" />
      {score && (
        <span className={`evalbar-label ${labelAtBottom ? 'bottom' : 'top'} ${whiteAhead ? 'on-white' : 'on-black'}`}>{label}</span>
      )}
    </div>
  );
}
