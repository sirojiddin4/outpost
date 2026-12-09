import { useEffect, useMemo, useRef, useState } from 'react';
import type { EngineScore } from '../../engine/types';
import type { MoveClassification } from '../../analysis/classify';
import { formatScore, graphPawns } from '../../analysis/scores';
import { CLASS_META } from './classMeta';

const MARKED: MoveClassification[] = ['brilliant', 'great', 'inaccuracy', 'mistake', 'miss', 'blunder'];

export interface GraphMove {
  label: string; // "21… Bh3"
  classification: MoveClassification | null;
}

/** Compresses pawns into −1..1 so ±1 is readable while ±10 still fits. */
export function squash(pawns: number): number {
  return 2 / (1 + Math.exp(-0.35 * pawns)) - 1;
}

export function EvalGraph(props: {
  /** White-POV score per position (index 0 = start); null = not analysed yet. */
  scores: (EngineScore | null)[];
  moves: GraphMove[];
  turningPoints: number[];
  ply: number;
  onSeek: (ply: number) => void;
  height?: number;
}) {
  const wrap = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(400);
  const [hover, setHover] = useState<number | null>(null);
  const H = props.height ?? 96;
  const n = props.scores.length - 1; // plies

  useEffect(() => {
    if (!wrap.current) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(120, Math.round(e!.contentRect.width))));
    ro.observe(wrap.current);
    return () => ro.disconnect();
  }, []);

  const pad = 4;
  const x = (i: number) => (n <= 0 ? 0 : (i / n) * width);
  const y = (s: EngineScore) => H / 2 - squash(graphPawns(s)) * (H / 2 - pad);

  const { area, line, known } = useMemo(() => {
    const pts: [number, number][] = [];
    props.scores.forEach((s, i) => { if (s) pts.push([x(i), y(s)]); });
    if (!pts.length) return { area: '', line: '', known: 0 };
    const line = pts.map(([px, py], i) => `${i ? 'L' : 'M'}${px.toFixed(1)},${py.toFixed(1)}`).join('');
    const last = pts[pts.length - 1]!;
    const area = `M0,${H}L${pts.map(([px, py]) => `${px.toFixed(1)},${py.toFixed(1)}`).join('L')}L${last[0].toFixed(1)},${H}Z`;
    return { area, line, known: pts.length };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.scores, width, H]);

  const idxFromEvent = (clientX: number) => {
    const r = wrap.current!.getBoundingClientRect();
    return Math.max(0, Math.min(n, Math.round(((clientX - r.left) / r.width) * n)));
  };

  const cur = Math.max(0, Math.min(n, props.ply));
  const curScore = props.scores[cur];
  const tip = hover != null && hover > 0 ? hover : null;
  const tipMove = tip != null ? props.moves[tip - 1] : null;

  return (
    <div
      ref={wrap}
      className="evalgraph"
      style={{ height: H }}
      tabIndex={0}
      role="slider"
      aria-label="Evaluation graph. Use arrow keys or click to move through the game."
      aria-valuemin={0}
      aria-valuemax={n}
      aria-valuenow={cur}
      aria-valuetext={cur ? `${props.moves[cur - 1]?.label ?? ''}, evaluation ${curScore ? formatScore(curScore) : 'pending'}` : 'Start position'}
      onMouseMove={(e) => setHover(idxFromEvent(e.clientX))}
      onMouseLeave={() => setHover(null)}
      onClick={(e) => props.onSeek(idxFromEvent(e.clientX))}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft') { e.preventDefault(); e.stopPropagation(); props.onSeek(Math.max(0, cur - 1)); }
        if (e.key === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); props.onSeek(Math.min(n, cur + 1)); }
      }}
    >
      <svg width={width} height={H} aria-hidden>
        <defs>
          <pattern id="mate-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
            <rect width="6" height="6" fill="transparent" />
            <line x1="0" y1="0" x2="0" y2="6" stroke="rgba(214,58,58,.55)" strokeWidth="3" />
          </pattern>
        </defs>
        <rect width={width} height={H} className="eg-bg" />
        {known > 0 && <path d={area} className="eg-area" />}
        <line x1="0" x2={width} y1={H / 2} y2={H / 2} className="eg-mid" />
        {/* Forced-mate positions: hatched band on the winning side's edge */}
        {props.scores.map((s, i) => s?.mate != null && (
          <rect key={`m${i}`} x={x(i) - width / Math.max(n, 1) / 2} width={Math.max(2, width / Math.max(n, 1))}
            y={graphPawns(s) > 0 ? 0 : H - 6} height={6} fill="url(#mate-hatch)" />
        ))}
        {props.turningPoints.map((tp) => (
          <line key={`t${tp}`} x1={x(tp)} x2={x(tp)} y1={0} y2={H} className="eg-turn" />
        ))}
        {known > 1 && <path d={line} className="eg-line" />}
        {hover != null && <line x1={x(hover)} x2={x(hover)} y1={0} y2={H} className="eg-hover" />}
        <line x1={x(cur)} x2={x(cur)} y1={0} y2={H} className="eg-cursor" />
        {props.moves.map((m, i) => {
          const s = props.scores[i + 1];
          if (!s || !m.classification || !MARKED.includes(m.classification)) return null;
          return <circle key={`c${i}`} cx={x(i + 1)} cy={y(s)} r={3.6} fill={CLASS_META[m.classification].color} className="eg-marker" />;
        })}
        {curScore && <circle cx={x(cur)} cy={y(curScore)} r={4.5} className="eg-dot" />}
      </svg>
      {tip != null && tipMove && (
        <div className="eg-tip" style={{ left: Math.min(Math.max(x(tip), 70), width - 70) }}>
          <div className="eg-tip-move">{tipMove.label}{tipMove.classification && <span style={{ color: CLASS_META[tipMove.classification].color }}> · {CLASS_META[tipMove.classification].label}</span>}</div>
          <div className="eg-tip-eval">
            {props.scores[tip - 1] ? formatScore(props.scores[tip - 1]!) : '…'} → {props.scores[tip] ? formatScore(props.scores[tip]!) : '…'}
          </div>
        </div>
      )}
    </div>
  );
}
