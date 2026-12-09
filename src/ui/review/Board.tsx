import { useEffect, useRef } from 'react';
import { Chessground } from '@lichess-org/chessground';
import type { Api } from '@lichess-org/chessground/api';
import type { DrawShape } from '@lichess-org/chessground/draw';
import type { Key } from '@lichess-org/chessground/types';
import { Chess, SQUARES } from 'chess.js';
import '@lichess-org/chessground/assets/chessground.base.css';
import '@lichess-org/chessground/assets/chessground.cburnett.css';
import '../styles/board-theme.css';
import type { MoveClassification } from '../../analysis/classify';
import type { Color } from '../../pgn/types';
import { badgeSvg } from './classMeta';

export interface BoardArrow { from: string; to: string; brush: 'best' | 'threat' | 'played' | 'tactic' }
export interface BoardCircle { square: string; brush: 'best' | 'threat' | 'tactic' }

export interface BoardProps {
  fen: string;
  orientation: Color;
  lastMove: [string, string] | null;
  /** Classification of the move that produced this position, shown on its destination square. */
  badge: { square: string; classification: MoveClassification } | null;
  arrows: BoardArrow[];
  circles?: BoardCircle[];
  /** Square tints by class name (e.g. "hl-blunder"). */
  tints?: { square: string; cls: string }[];
  /** Allow the user to move pieces (legal moves only). */
  interactive: boolean;
  onUserMove?: (uci: string) => void;
}

const BRUSHES = {
  best: { key: 'best', color: '#6fae2e', opacity: 0.85, lineWidth: 12 },
  threat: { key: 'threat', color: '#d63a3a', opacity: 0.8, lineWidth: 12 },
  played: { key: 'played', color: '#f08a32', opacity: 0.7, lineWidth: 10 },
  tactic: { key: 'tactic', color: '#4f8fd8', opacity: 0.8, lineWidth: 10 },
};

function legalDests(fen: string): Map<Key, Key[]> {
  const g = new Chess(fen);
  const dests = new Map<Key, Key[]>();
  for (const s of SQUARES) {
    const ms = g.moves({ square: s, verbose: true });
    if (ms.length) dests.set(s as Key, ms.map((m) => m.to as Key));
  }
  return dests;
}

export function Board(props: BoardProps) {
  const el = useRef<HTMLDivElement>(null);
  const api = useRef<Api | null>(null);
  const onMove = useRef(props.onUserMove);
  onMove.current = props.onUserMove;

  useEffect(() => {
    if (!el.current) return;
    api.current = Chessground(el.current, {
      coordinates: true,
      animation: { enabled: true, duration: 180 },
      highlight: { lastMove: true, check: true },
      drawable: { enabled: true, visible: true, brushes: { ...BRUSHES } as never },
      draggable: { enabled: true, showGhost: true },
      movable: { free: false, showDests: true },
      premovable: { enabled: false },
    });
    // Chessground caches square bounds: recompute pieces and overlays whenever the board is resized.
    const ro = new ResizeObserver(() => {
      document.body.dispatchEvent(new Event('chessground.resize'));
      api.current?.redrawAll();
    });
    ro.observe(el.current);
    return () => { ro.disconnect(); api.current?.destroy(); api.current = null; };
  }, []);

  useEffect(() => {
    const cg = api.current;
    if (!cg) return;
    const g = new Chess(props.fen);
    const turn: Color = g.turn() === 'w' ? 'white' : 'black';
    const custom = new Map<Key, string>();
    props.tints?.forEach((t) => custom.set(t.square as Key, t.cls));
    cg.set({
      fen: props.fen,
      orientation: props.orientation,
      turnColor: turn,
      check: g.inCheck() ? turn : false,
      lastMove: props.lastMove ? (props.lastMove as Key[]) : undefined,
      highlight: { lastMove: !props.tints?.length, check: true, custom },
      movable: {
        color: props.interactive ? turn : undefined,
        dests: props.interactive ? legalDests(props.fen) : new Map(),
        events: {
          after: (orig, dest) => {
            const piece = g.get(orig as never);
            const promo = piece?.type === 'p' && (dest[1] === '8' || dest[1] === '1') ? 'q' : '';
            onMove.current?.(orig + dest + promo);
          },
        },
      },
    });
    const shapes: DrawShape[] = [
      ...props.arrows.map((a) => ({ orig: a.from as Key, dest: a.to as Key, brush: a.brush })),
      ...(props.circles ?? []).map((c) => ({ orig: c.square as Key, brush: c.brush })),
    ];
    if (props.badge) {
      shapes.push({
        orig: props.badge.square as Key,
        // Custom SVGs are placed at the square's top-left corner (1 square = 100 units): pin the badge to the top-right corner.
        customSvg: { html: `<g transform="translate(68,-12) scale(0.42)">${badgeSvg(props.badge.classification)}</g>` },
      });
    }
    cg.setAutoShapes(shapes);
  }, [props.fen, props.orientation, props.lastMove, props.badge, props.arrows, props.circles, props.tints, props.interactive]);

  return <div ref={el} className="cg-wrap board" aria-label="Chess board" />;
}
