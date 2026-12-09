import { useCallback, useEffect, useRef, useState } from 'react';
import { EnginePool, defaultPoolSize } from '../../engine/pool';
import { createWorkerTransport } from '../../engine/workerTransport';
import { AbortedError } from '../../engine/session';
import { ENGINE_ID } from '../../engine/types';
import { AnalysisRun, type AnalysisProgress } from '../../analysis/orchestrator';
import { CLASSIFIER_VERSION } from '../../analysis/classify';
import type { Review } from '../../analysis/review';
import { loadOpenings } from '../../openings/book';
import { idbPositionCache, reviewId, saveReview } from '../../storage/db';
import { clearPendingJob, savePendingJob } from '../../storage/pendingJob';
import type { GameInput } from '../ImportPanel';

export type AnalysisStatus = 'running' | 'paused' | 'cancelled' | 'error' | 'done';

export interface AnalysisState {
  progress: AnalysisProgress | null;
  status: AnalysisStatus;
  error: string | null;
  review: Review | null;
  elapsed: number;
  pause(): void;
  resume(): void;
  cancel(): void;
  retry(): void;
}

/** Runs the engine analysis for a game, with pause/cancel/resume and persistence. */
export function useAnalysis(input: GameInput): AnalysisState {
  const [progress, setProgress] = useState<AnalysisProgress | null>(null);
  const [status, setStatus] = useState<AnalysisStatus>('running');
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<Review | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const runRef = useRef<AnalysisRun | null>(null);
  const { game } = input;

  useEffect(() => {
    let alive = true;
    const t0 = performance.now();
    const tick = setInterval(() => alive && setElapsed((performance.now() - t0) / 1000), 500);
    setStatus('running');
    setError(null);
    setElapsed(0);
    savePendingJob({ pgn: input.pgnText, userColor: input.userColor, depth: input.depth, white: game.meta.white, black: game.meta.black });

    const pool = new EnginePool((onErr) => createWorkerTransport(onErr), defaultPoolSize());
    (async () => {
      const openings = await loadOpenings().catch(() => null);
      const run = new AnalysisRun(pool, idbPositionCache, { game, openings, opening: input.opening, preset: input.depth, pov: input.userColor }, (p) => alive && setProgress(p));
      runRef.current = run;
      try {
        const r = await run.run();
        if (!alive) return;
        setReview(r);
        setStatus('done');
        clearPendingJob();
        const id = await reviewId(input.pgnText, input.userColor, input.depth, CLASSIFIER_VERSION);
        await saveReview({
          id, pgn: input.pgnText, white: game.meta.white, black: game.meta.black, result: game.meta.result, date: game.meta.date,
          userColor: input.userColor, depth: input.depth, engine: ENGINE_ID, classifierVersion: CLASSIFIER_VERSION, createdAt: Date.now(), review: r,
        });
      } catch (e) {
        if (!alive) return;
        if (e instanceof AbortedError) setStatus('cancelled');
        else { setStatus('error'); setError((e as Error).message); }
      } finally {
        clearInterval(tick);
        pool.terminate();
      }
    })();
    return () => { alive = false; clearInterval(tick); runRef.current?.cancel(); pool.terminate(); };
  }, [input, game, attempt]);

  return {
    progress, status, error, review, elapsed,
    pause: useCallback(() => { runRef.current?.pause(); setStatus('paused'); }, []),
    resume: useCallback(() => { runRef.current?.resume(); setStatus('running'); }, []),
    cancel: useCallback(() => runRef.current?.cancel(), []),
    retry: useCallback(() => setAttempt((a) => a + 1), []),
  };
}
