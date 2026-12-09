import { useState } from 'react';
import { ImportPanel, type GameInput } from './ui/ImportPanel';
import { ReviewScreen } from './ui/review/ReviewScreen';
import { BrandMark } from './ui/BrandMark';
import { clearPendingJob, loadPendingJob, type PendingJob } from './storage/pendingJob';
import { parsePgn } from './pgn/parsePgn';
import { identifyOpening, loadOpenings } from './openings/book';

async function inputFromPending(job: PendingJob): Promise<GameInput> {
  const game = parsePgn(job.pgn);
  const openings = await loadOpenings().catch(() => null);
  const opening = openings ? identifyOpening(openings, game.plies.map((p) => p.fenAfter)) : null;
  return { pgnText: job.pgn, game, opening, userColor: job.userColor, depth: job.depth };
}

export function App() {
  const [input, setInput] = useState<GameInput | null>(null);
  const [pending, setPending] = useState<PendingJob | null>(() => loadPendingJob());

  const banner = pending && (
    <div className="resume-banner" role="status">
      <div>
        <strong>Unfinished analysis</strong>
        <span className="muted"> · {pending.white} vs {pending.black}. Finished positions were saved.</span>
      </div>
      <div className="row">
        <button className="btn" type="button" onClick={() => { void inputFromPending(pending).then(setInput).catch(() => { clearPendingJob(); setPending(null); }); }}>
          Resume
        </button>
        <button className="btn btn-ghost" type="button" onClick={() => { clearPendingJob(); setPending(null); }}>Dismiss</button>
      </div>
    </div>
  );

  return (
    <>
      <header className="topbar">
        <div className="brand"><BrandMark /> Outpost <small>Game Review</small></div>
      </header>
      {!input ? (
        <ImportPanel onAnalyse={setInput} banner={banner} />
      ) : (
        <ReviewScreen input={input} onNewGame={() => { setInput(null); setPending(loadPendingJob()); }} />
      )}
    </>
  );
}
