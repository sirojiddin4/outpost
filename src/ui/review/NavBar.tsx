const I = {
  first: 'M7 6v12M19 6l-8 6 8 6z',
  prev: 'M16 6l-8 6 8 6z',
  next: 'M8 6l8 6-8 6z',
  last: 'M17 6v12M5 6l8 6-8 6z',
  flip: 'M7 4v13M7 4L3.5 7.5M7 4l3.5 3.5M17 20V7M17 20l-3.5-3.5M17 20l3.5-3.5',
};
function Icon({ d, filled = true }: { d: string; filled?: boolean }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden>
      <path d={d} fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth={filled ? 1.5 : 2} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function FlipBoard({ onFlip }: { onFlip: () => void }) {
  return <button type="button" className="nav-btn" onClick={onFlip} aria-label="Flip board" title="Flip board (F)"><Icon d={I.flip} filled={false} /></button>;
}

export function NavBar(props: { playing: boolean; canPlay: boolean; onPlay: () => void; ply: number; max: number; onSeek: (p: number) => void }) {
  const { ply, max, onSeek } = props;
  return (
    <nav className="navbar" aria-label="Move navigation">
      <button type="button" className="nav-btn" onClick={() => onSeek(0)} disabled={ply === 0} aria-label="First move" title="First (Home)"><Icon d={I.first} /></button>
      <button type="button" className="nav-btn" onClick={() => onSeek(ply - 1)} disabled={ply === 0} aria-label="Previous move" title="Previous (←)"><Icon d={I.prev} /></button>
      <button type="button" className="nav-btn primary" disabled={!props.canPlay || ply >= max}
        onClick={props.onPlay} aria-label={props.playing ? 'Pause' : 'Play'}
        title={props.playing ? 'Pause' : 'Play to the next turning point'}>
        {props.playing ? '❚❚' : '▶'} {props.playing ? 'Pause' : 'Play'}
      </button>
      <button type="button" className="nav-btn" onClick={() => onSeek(ply + 1)} disabled={ply >= max} aria-label="Next move" title="Next (→)"><Icon d={I.next} /><span>Next</span></button>
      <button type="button" className="nav-btn" onClick={() => onSeek(max)} disabled={ply >= max} aria-label="Last move" title="Last (End)"><Icon d={I.last} /></button>
    </nav>
  );
}
