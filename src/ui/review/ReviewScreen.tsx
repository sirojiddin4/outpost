import { gameTakeaway } from '../../coach/takeaway';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Chess } from 'chess.js';
import type { EngineScore } from '../../engine/types';
import { DEPTH_SETTINGS } from '../../analysis/orchestrator';
import type { Color } from '../../pgn/types';
import type { GameInput } from '../ImportPanel';
import { useAnalysis } from './useAnalysis';
import { Board, type BoardArrow } from './Board';
import { EvalBar } from './EvalBar';
import { PlayerStrip } from './PlayerStrip';
import { EvalGraph, type GraphMove } from './EvalGraph';
import { MoveList } from './MoveList';
import { FlipBoard, NavBar } from './NavBar';
import { CoachBubble, type DemoState } from './CoachBubble';
import type { BoardCircle } from './Board';
import { SummaryPanel } from './SummaryPanel';

interface Exploration { basePly: number; uci: string[]; san: string[]; fens: string[] }

function useMediaQuery(q: string) {
  const [m, setM] = useState(() => window.matchMedia(q).matches);
  useEffect(() => {
    const mq = window.matchMedia(q);
    const h = () => setM(mq.matches);
    mq.addEventListener('change', h);
    return () => mq.removeEventListener('change', h);
  }, [q]);
  return m;
}

export function ReviewScreen({ input, onNewGame }: { input: GameInput; onNewGame: () => void }) {
  const { game, userColor } = input;
  const a = useAnalysis(input);
  const n = game.plies.length;
  const [ply, setPly] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [orientation, setOrientation] = useState<Color>(userColor);
  const [tab, setTab] = useState<'review' | 'summary'>('review');
  const [showBest, setShowBest] = useState(true);
  const [explore, setExplore] = useState<Exploration | null>(null);
  const [demo, setDemo] = useState<DemoState | null>(null);
  const mobile = useMediaQuery('(max-width: 767px)');

  // Open on the summary once analysis completes.
  useEffect(() => { if (a.status === 'done') setTab('summary'); }, [a.status]);

  const seek = useCallback((p: number) => { setPlaying(false); setExplore(null); setDemo(null); setPly(Math.max(0, Math.min(n, p))); }, [n]);
  const demoStep = useCallback((s: number) => setDemo((d) => (d ? { ...d, step: Math.max(0, Math.min(d.ill.steps.length - 1, s)), playing: false } : d)), []);

  // Auto-play a coach line one move every 900 ms.
  useEffect(() => {
    if (!demo?.playing) return;
    if (demo.step >= demo.ill.steps.length - 1) { setDemo({ ...demo, playing: false }); return; }
    const t = setTimeout(() => setDemo((d) => (d ? { ...d, step: d.step + 1 } : d)), 900);
    return () => clearTimeout(t);
  }, [demo]);

  const review = a.review;
  // Stop on the same positions highlighted in the evaluation graph.
  useEffect(() => {
    if (!playing) return;
    if (!review || demo || explore || tab !== 'review' || ply >= n) {
      setPlaying(false);
      return;
    }
    const timer = setTimeout(() => {
      const next = ply + 1;
      setPly(next);
      if (next === n || review.summary.turningPoints.includes(next)) setPlaying(false);
    }, 1100);
    return () => clearTimeout(timer);
  }, [playing, review, demo, explore, tab, ply, n]);

  const scores: (EngineScore | null)[] = useMemo(
    () => review ? review.positionScores : (a.progress?.evals ?? new Array(n + 1).fill(null)).map((e) => e?.lines[0]?.score ?? null),
    [review, a.progress, n],
  );
  const classifications = useMemo(() => game.plies.map((_, i) => review?.moves[i]?.classification ?? null), [review, game]);
  const graphMoves: GraphMove[] = useMemo(
    () => game.plies.map((p, i) => ({ label: `${p.moveNumber}${p.color === 'white' ? '.' : '…'} ${p.san}`, classification: classifications[i] ?? null })),
    [game, classifications],
  );

  // ---- current position (main line or exploration)
  const mainFen = ply === 0 ? game.startFen : game.plies[ply - 1]!.fenAfter;
  const demoStepData = demo ? demo.ill.steps[demo.step]! : null;
  const fen = demoStepData ? demoStepData.fen : explore ? explore.fens[explore.fens.length - 1]! : mainFen;
  const move = !explore && ply > 0 ? review?.moves[ply - 1] ?? null : null;
  const lastPly = ply > 0 ? game.plies[ply - 1]! : null;

  const lastMove: [string, string] | null = demoStepData
    ? demoStepData.uci ? [demoStepData.uci.slice(0, 2), demoStepData.uci.slice(2, 4)] : null
    : explore
    ? [explore.uci.at(-1)!.slice(0, 2), explore.uci.at(-1)!.slice(2, 4)]
    : lastPly ? [lastPly.from, lastPly.to] : null;

  const arrows: BoardArrow[] = useMemo(() => {
    if (!move || !showBest) return [];
    if (['best', 'book', 'forced', 'brilliant', 'great'].includes(move.classification) || move.bestMoveUci === move.playedMoveUci) return [];
    return [{ from: move.bestMoveUci.slice(0, 2), to: move.bestMoveUci.slice(2, 4), brush: 'best' }];
  }, [move, showBest]);
  const badge = useMemo(() => (move && lastPly ? { square: lastPly.to, classification: move.classification } : null), [move, lastPly]);
  const tints = useMemo(
    () => (move && lastPly ? [{ square: lastPly.from, cls: `hl-${move.classification}` }, { square: lastPly.to, cls: `hl-${move.classification}` }] : []),
    [move, lastPly],
  );

  const onUserMove = useCallback((uci: string) => {
    if (!explore && ply < n && game.plies[ply]!.uci === uci) { setPly(ply + 1); return; }
    const base = explore ?? { basePly: ply, uci: [], san: [], fens: [mainFen] };
    const g = new Chess(base.fens[base.fens.length - 1]);
    try {
      const m = g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
      setExplore({ basePly: base.basePly, uci: [...base.uci, uci], san: [...base.san, m.san], fens: [...base.fens, g.fen()] });
    } catch { /* illegal: board snaps back */ }
  }, [explore, ply, n, game, mainFen]);

  // ---- keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target;
      if ((t instanceof Element && t.closest('input, textarea, select, [contenteditable="true"]')) || e.altKey || e.ctrlKey || e.metaKey) return;
      if (demo) {
        const last = demo.ill.steps.length - 1;
        const k = e.key;
        if (k === 'Escape') { e.preventDefault(); setDemo(null); return; }
        if (k === 'ArrowRight' || k === 'ArrowLeft' || k === 'Home' || k === 'End') {
          e.preventDefault();
          demoStep(k === 'ArrowRight' ? demo.step + 1 : k === 'ArrowLeft' ? demo.step - 1 : k === 'Home' ? 0 : last);
          return;
        }
      }
      if (explore && (e.key === 'Escape' || e.key === 'ArrowLeft')) {
        e.preventDefault();
        if (e.key === 'Escape' || explore.uci.length === 1) setExplore(null);
        else setExplore({ ...explore, uci: explore.uci.slice(0, -1), san: explore.san.slice(0, -1), fens: explore.fens.slice(0, -1) });
        return;
      }
      switch (e.key) {
        case 'ArrowRight': e.preventDefault(); seek(ply + 1); break;
        case 'ArrowLeft': e.preventDefault(); seek(ply - 1); break;
        case 'ArrowUp': case 'Home': e.preventDefault(); seek(0); break;
        case 'ArrowDown': case 'End': e.preventDefault(); seek(n); break;
        case 'f': case 'F': setOrientation((o) => (o === 'white' ? 'black' : 'white')); break;
        case 'b': case 'B': setShowBest((s) => !s); break;
        case 'Escape': setExplore(null); break;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [ply, n, seek, explore, demo, demoStep]);

  // ---- clocks (from [%clk] comments, if any)
  const clockAt = (c: Color): number | null => {
    for (let i = ply - 1; i >= 0; i--) { const p = game.plies[i]!; if (p.color === c && p.clockSeconds != null) return p.clockSeconds; }
    return game.plies.some((p) => p.clockSeconds != null) ? game.meta.timeControl?.baseSeconds ?? null : null;
  };
  const toMove: Color = new Chess(fen).turn() === 'w' ? 'white' : 'black';
  const strip = (c: Color) => (
    <PlayerStrip color={c} name={c === 'white' ? game.meta.white : game.meta.black} rating={c === 'white' ? game.meta.whiteElo : game.meta.blackElo}
      isUser={c === userColor} fen={fen} clock={clockAt(c)} toMove={toMove === c} />
  );
  const top: Color = orientation === 'white' ? 'black' : 'white';

  const s = DEPTH_SETTINGS[input.depth];
  const p = a.progress;
  const pct = p ? (p.pass === 2 ? 85 + 15 * (p.total ? p.done / p.total : 1) : 85 * (p.done / p.total)) : 0;
  const analysing = a.status !== 'done';

  const progressCard = analysing && (
    <section className="progress-card" aria-live="polite">
      <div className="row spread">
        <div>
          <div className="progress-title">
            {a.status === 'cancelled' ? 'Analysis stopped' : a.status === 'error' ? 'Analysis failed' : a.status === 'paused' ? 'Paused'
              : p?.pass === 2 ? 'Double-checking critical moments' : 'Analysing with Stockfish'}
          </div>
          <div className="muted">
            {p?.pass === 2 ? `${p.done} / ${p.total} at depth ${s.verifyDepth}` : `${p?.done ?? 0} / ${n + 1} positions · depth ${s.depth}`}
            {p?.cached ? ` · ${p.cached} cached` : ''} · {Math.round(a.elapsed)} s
          </div>
        </div>
        <div className="row">
          {a.status === 'running' && <button className="btn sm" type="button" onClick={a.pause}>Pause</button>}
          {a.status === 'paused' && <button className="btn sm" type="button" onClick={a.resume}>Resume</button>}
          {(a.status === 'running' || a.status === 'paused') && <button className="btn sm btn-ghost" type="button" onClick={a.cancel}>Cancel</button>}
          {(a.status === 'cancelled' || a.status === 'error') && <button className="btn sm" type="button" onClick={a.retry}>Resume analysis</button>}
        </div>
      </div>
      <div className="bar" role="progressbar" aria-label="Analysis progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)}>
        <div className="bar-fill" style={{ width: `${pct}%` }} />
      </div>
      {a.error && <div className="error" role="alert">{a.error}</div>}
    </section>
  );

  const evalScore = explore || demo ? null : scores[ply] ?? null;
  const demoArrows: BoardArrow[] = demoStepData ? demoStepData.arrows : [];
  const demoCircles: BoardCircle[] = demoStepData ? demoStepData.circles : [];

  return (
    <main className="review" data-ply={demo ? `d${demo.step}` : explore ? `x${explore.uci.length}` : ply} data-status={a.status}>
      <section className="board-area" aria-label="Board">
        {strip(top)}
        <div className="board-row">
          <EvalBar score={evalScore} orientation={orientation} pending={!evalScore} />
          <div className="board-box" data-fen={fen}>
            <Board fen={fen} orientation={orientation} lastMove={lastMove} badge={explore || demo ? null : badge} arrows={demo ? demoArrows : explore ? [] : arrows}
              circles={demo ? demoCircles : []} tints={explore || demo ? [] : tints} interactive={!demo} onUserMove={onUserMove} />
          </div>
        </div>
        {strip(orientation)}
      </section>

      <aside className="panel" aria-label="Game analysis">
        <header className="panel-head">
          <div className="tabs" role="tablist">
            <button role="tab" type="button" aria-selected={tab === 'review'} onClick={() => setTab('review')}>Review</button>
            <button role="tab" type="button" aria-selected={tab === 'summary'} disabled={!review} onClick={() => setTab('summary')}>Summary</button>
          </div>
          <button type="button" className="nav-btn arrow-toggle" aria-label="Best move arrow"
            title="Toggle best-move arrow (B)" aria-pressed={showBest} onClick={() => setShowBest(x => !x)}>↗</button>
          <FlipBoard onFlip={() => setOrientation(o => o === 'white' ? 'black' : 'white')} />
          <button type="button" className="btn sm btn-ghost" onClick={onNewGame}>New game</button>
        </header>

        {progressCard}

        {tab === 'summary' && review ? (
          <div className="panel-scroll">
            <SummaryPanel review={review} game={game} userColor={userColor} onSeek={(x) => { setTab('review'); seek(x); }}
              onStart={() => { setTab('review'); seek(1); }} />
          </div>
        ) : (
          <>
            <CoachBubble takeaway={review && ply === n && !explore && !demo ? gameTakeaway(review.moves, userColor) : null}
              game={game} opening={input.opening} ply={ply} move={move} analysing={analysing} userColor={userColor}
              exploring={!!explore}
              demo={demo} onDemo={(ill) => setDemo(ill ? { ill, step: ill.focus, playing: false } : null)} onDemoStep={demoStep}
              />
            {explore && (
              <div className="explore-chip">
                <span>Exploring: <span className="san">{explore.san.join(' ')}</span></span>
                <button type="button" className="btn sm" onClick={() => setExplore(null)}>Return to game</button>
              </div>
            )}
            <div className="section-label">Game evaluation</div>
            <EvalGraph scores={scores} moves={graphMoves} turningPoints={review?.summary.turningPoints ?? []} ply={ply} onSeek={seek} height={mobile ? 52 : 64} />
            <div className="section-label">Moves <span>{ply} / {n}</span></div>
            <MoveList plies={game.plies} classifications={classifications} ply={ply} onSeek={seek} compact={mobile} />
          </>
        )}
        {/* While a coach line is open, the navigation bar steps through that line. */}
        <NavBar playing={demo?.playing ?? playing} canPlay={!!review && !explore}
          onPlay={() => {
            setTab('review');
            if (demo) setDemo({ ...demo, playing: !demo.playing });
            else setPlaying(value => !value);
          }}
          ply={demo ? demo.step : ply} max={demo ? demo.ill.steps.length - 1 : n} onSeek={demo ? demoStep : seek}
          />
      </aside>
    </main>
  );
}
