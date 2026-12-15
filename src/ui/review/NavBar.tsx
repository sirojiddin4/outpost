import { ChevronFirst, ChevronLast, ChevronLeft, ChevronRight, ArrowUpDown } from 'lucide-react';

export function NavBar(props: { ply: number; max: number; onSeek: (p: number) => void; onFlip: () => void }) {
  const { ply, max, onSeek } = props;
  return (
    <nav className="navbar" aria-label="Move navigation">
      <button type="button" className="nav-btn" onClick={() => onSeek(0)} disabled={ply === 0} aria-label="First move" title="First (Home)"><ChevronFirst size={21} /></button>
      <button type="button" className="nav-btn" onClick={() => onSeek(ply - 1)} disabled={ply === 0} aria-label="Previous move" title="Previous (←)"><ChevronLeft size={21} /></button>
      <button type="button" className="nav-btn primary" onClick={() => onSeek(ply + 1)} disabled={ply >= max} aria-label="Next move" title="Next (→)"><ChevronRight size={21} /> Next</button>
      <button type="button" className="nav-btn" onClick={() => onSeek(max)} disabled={ply >= max} aria-label="Last move" title="Last (End)"><ChevronLast size={21} /></button>
      <button type="button" className="nav-btn" onClick={props.onFlip} aria-label="Flip board" title="Flip board (F)"><ArrowUpDown size={21} /></button>
    </nav>
  );
}
