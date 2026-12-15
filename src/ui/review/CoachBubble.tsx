import { Fragment } from 'react';
import type { MoveAnalysis } from '../../analysis/review';
import { formatScore } from '../../analysis/scores';
import type { Illustration } from '../../coach/compose';
import type { ParsedGame } from '../../pgn/types';
import type { OpeningInfo } from '../../openings/book';
import { Lightbulb, Play, Pause, ChevronFirst, ChevronLeft, ChevronRight, MoveUpRight, Sparkles, Cpu } from 'lucide-react';
import { ClassIcon } from './ClassIcon';
import { headline } from './classMeta';

export interface DemoState { ill: Illustration; step: number; playing: boolean }

// A numbered move followed by any further moves of the same line ("35.Be6 Rh8 36.Bxa2 Rxh5").
const ONE = String.raw`(?:[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?|O-O(?:-O)?)[+#]?(?![\w-])`;
const MOVE_TOKEN = new RegExp(String.raw`(\d+(?:\.|…)${ONE}(?:\s+(?:\d+(?:\.|…))?${ONE})*)`, 'g');

/** Renders coach text with move sequences in the notation style. */
function Rich({ text }: { text: string }) {
  const parts = text.split(MOVE_TOKEN);
  return <>{parts.map((p, i) => (i % 2 ? <span key={i} className="san">{p}</span> : <Fragment key={i}>{p}</Fragment>))}</>;
}

const ACTION_LABEL: Record<string, string> = { why: 'Show idea', best: 'Best line', played: 'Engine reply' };

export function CoachBubble(props: {
  game: ParsedGame;
  opening: OpeningInfo | null;
  ply: number;
  move: MoveAnalysis | null;
  analysing: boolean;
  userColor: 'white' | 'black';
  showBest: boolean;
  onToggleBest: () => void;
  exploring: boolean;
  demo: DemoState | null;
  onDemo: (ill: Illustration | null) => void;
  onDemoStep: (step: number) => void;
  onDemoPlay: (playing: boolean) => void;
}) {
  const { game, ply, move, demo } = props;
  const p = ply > 0 ? game.plies[ply - 1] : null;

  const current = p && !props.exploring ? move : null;
  let body: React.ReactNode;
  if (props.exploring) {
    body = <p className="coach-text">You are exploring your own moves. Use “Return to game” to go back to the moves that were played.</p>;
  } else if (!p) {
    body = (
      <>
        <div className="coach-head"><span className="coach-title">Let’s review this game</span></div>
        <p className="coach-text">
          You played {props.userColor}. {game.meta.resultDescription}
          {props.opening ? ` after a ${props.opening.family}.` : '.'} Step through the moves with → or click any move.
        </p>
      </>
    );
  } else if (!move) {
    body = (
      <div className="coach-head">
        <span className="coach-title">{p.moveNumber}{p.color === 'white' ? '.' : '…'} {p.san}</span>
        <span className="muted">{props.analysing ? 'analysing…' : 'not analysed'}</span>
      </div>
    );
  } else {
    const c = move.classification;
    body = (
      <>
        <div className="coach-head">
          <ClassIcon c={c} size={24} />
          <span className="coach-title" >{headline(move.playedMove, c)}</span>
          <span className="eval-chip" title="Engine evaluation after the move (White’s point of view)">{formatScore(move.scoreAfter)}</span>
        </div>
        <div className="coach-text">
          {move.coach.sentences.filter(s => s.role !== 'better').map((s, i) => (
            <p key={i} className={`coach-s coach-s-${s.role}`}><Rich text={s.text} /></p>
          ))}
        </div>

      </>
    );
  }

  const ills = move && !props.exploring ? move.coach.illustrations : [];

  return (
    <section className="coach" aria-live="polite">
      <div className="coach-main">
        <img className="coach-avatar" src={import.meta.env.BASE_URL + 'coach.png'} alt="Chess coach" />
        <div className="coach-body">{body}</div>
      </div>
      {current && !demo && current.coach.sentences.filter(s => s.role === 'better').map((s, i) => (
        <div className="coach-option" key={i}>
          <div className="lesson-label"><Sparkles size={16} /> Alternative</div>
          <p className="coach-s"><Rich text={s.text} /></p>
        </div>
      ))}
      {current?.learningPoint && !demo && (
        <aside className="coach-tip">
          <div className="lesson-label"><Lightbulb size={16} /> Coach’s tip</div>
          {current.learningPoint}
        </aside>
      )}
      <div className="coach-tools">
        {move && !props.exploring && !demo && (
          <div className="coach-actions">
            {ills.map((il) => (
              <button key={il.id} type="button" className={`chip${il.id === 'why' ? ' chip-primary' : ''}`} onClick={() => props.onDemo(il)}
                title={il.id === 'why' ? `Play through: ${il.title}` : il.title}>
                <Play size={14} />{il.id === 'why' ? `${ACTION_LABEL.why}: ${il.title}` : ACTION_LABEL[il.id] ?? il.title}
              </button>
            ))}
            <button type="button" className={`chip${props.showBest ? ' on' : ''}`} aria-pressed={props.showBest} onClick={props.onToggleBest} title="Toggle best-move arrow (B)">
              <MoveUpRight size={16} /> Best move arrow
            </button>
          </div>
        )}
        {current && !demo && (
          <details className="coach-meta" key={ply}>
            <summary><Cpu size={15} /> Analysis details</summary>
            Depth {current.analysisDepth}{current.verified ? ' · double-checked' : ''} · {current.confidence} confidence
          </details>
        )}
        {demo && <LineStepper demo={demo} onStep={props.onDemoStep} onPlay={props.onDemoPlay} onClose={() => props.onDemo(null)} />}
      </div>
    </section>
  );
}

function LineStepper({ demo, onStep, onPlay, onClose }: {
  demo: DemoState; onStep: (s: number) => void; onPlay: (p: boolean) => void; onClose: () => void;
}) {
  const { ill, step } = demo;
  const last = ill.steps.length - 1;
  return (
    <div className="stepper" role="group" aria-label={`${ill.title} line`}>
      <div className="stepper-head">
        <span className="stepper-title">{ill.title}</span>
        <span className="muted">{step} / {last}</span>
      </div>
      <ol className="stepper-moves">
        {ill.steps.slice(1).map((s, i) => (
          <li key={i}>
            <button type="button" className={`stepper-move${i + 1 === step ? ' on' : ''}${i + 1 === ill.focus ? ' key' : ''}`} aria-current={i + 1 === step}
              onClick={() => onStep(i + 1)}>{s.label}</button>
          </li>
        ))}
      </ol>
      <div className="stepper-controls">
        <button type="button" className="nav-btn sm" aria-label="Start of line" onClick={() => onStep(0)} disabled={step === 0}><ChevronFirst size={18} /></button>
        <button type="button" className="nav-btn sm" aria-label="Previous step" onClick={() => onStep(step - 1)} disabled={step === 0}><ChevronLeft size={18} /></button>
        <button type="button" className="nav-btn sm" aria-label={demo.playing ? 'Pause' : 'Play line'} onClick={() => onPlay(!demo.playing)}>{demo.playing ? <Pause size={16} /> : <Play size={16} />}</button>
        <button type="button" className="nav-btn sm" aria-label="Next step" onClick={() => onStep(step + 1)} disabled={step === last}><ChevronRight size={18} /></button>
        <button type="button" className="btn sm" onClick={onClose}>Back to game</button>
      </div>
    </div>
  );
}
