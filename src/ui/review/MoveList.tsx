import { useEffect, useRef } from 'react';
import type { MoveClassification } from '../../analysis/classify';
import type { MoveNode, PlyRecord } from '../../pgn/types';
import { ClassIcon } from './ClassIcon';

/** "7… Bxc3+ 8. bxc3 Qxc3+ 9. Qd2 (9. Kf1 gxf6)" */
export function lineText(nodes: MoveNode[]): string {
  return nodes
    .map((m, i) => {
      const num = m.color === 'white' ? `${m.moveNumber}. ` : i === 0 ? `${m.moveNumber}… ` : '';
      const nested = m.variations.map((v) => ` (${lineText(v)})`).join('');
      return `${num}${m.san}${nested}`;
    })
    .join(' ');
}

interface Row { moveNumber: number; white: PlyRecord | null; black: PlyRecord | null }

export function MoveList(props: {
  plies: PlyRecord[];
  classifications: (MoveClassification | null)[];
  ply: number;
  onSeek: (ply: number) => void;
  compact?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current?.querySelector<HTMLElement>('[aria-current="true"]');
    const c = box.current;
    if (!el || !c) return;
    if (props.compact) {
      c.scrollLeft = el.offsetLeft - c.clientWidth / 2 + el.clientWidth / 2;
    } else {
      const top = el.offsetTop - c.offsetTop;
      if (top < c.scrollTop + 8) c.scrollTop = top - 8;
      else if (top + el.offsetHeight > c.scrollTop + c.clientHeight - 8) c.scrollTop = top + el.offsetHeight - c.clientHeight + 8;
    }
  }, [props.ply, props.compact]);

  const rows: Row[] = [];
  for (const p of props.plies) {
    let r = rows[rows.length - 1];
    if (!r || r.moveNumber !== p.moveNumber || (p.color === 'white' && r.white)) {
      r = { moveNumber: p.moveNumber, white: null, black: null };
      rows.push(r);
    }
    r[p.color] = p;
  }

  const cell = (p: PlyRecord | null) => {
    if (!p) return <span className="ml-cell empty">…</span>;
    const c = props.classifications[p.ply - 1];
    return (
      <button type="button" className="ml-cell" aria-current={props.ply === p.ply} onClick={() => props.onSeek(p.ply)}
        aria-label={`${p.moveNumber}${p.color === 'white' ? '.' : '…'} ${p.san}${c ? `, ${c}` : ''}`}>
        {c ? <ClassIcon c={c} size={16} /> : <span className="ml-icon-ph" />}
        <span className="ml-san">{p.san}</span>
      </button>
    );
  };

  if (props.compact) {
    return (
      <div className="movelist compact" ref={box} role="list" aria-label="Moves">
        {props.plies.map((p) => (
          <span key={p.ply} role="listitem" className="ml-compact-item">
            {p.color === 'white' && <span className="ml-num">{p.moveNumber}.</span>}
            {cell(p)}
          </span>
        ))}
      </div>
    );
  }

  return (
    <div className="movelist" ref={box} role="list" aria-label="Moves">
      {rows.map((r) => (
        <div key={`${r.moveNumber}-${r.white?.ply ?? r.black?.ply}`} role="listitem">
          <div className="ml-row">
            <span className="ml-num">{r.moveNumber}.</span>
            {cell(r.white)}
            {cell(r.black)}
          </div>
          {[r.white, r.black].map((p) =>
            p?.variations.length ? (
              <div key={`v${p.ply}`} className="ml-var" title="Side-line from the PGN (not played)">
                {p.variations.map((v, i) => <span key={i}>({lineText(v)}) </span>)}
              </div>
            ) : null,
          )}
        </div>
      ))}
    </div>
  );
}
