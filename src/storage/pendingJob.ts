import type { Color } from '../pgn/types';
import type { Depth } from './prefs';

/** An analysis that was started but not finished (e.g. the tab was refreshed). */
export interface PendingJob {
  pgn: string;
  userColor: Color;
  depth: Depth;
  white: string;
  black: string;
  startedAt?: number;
}
const KEY = 'outpost.pendingJob.v1';

export function savePendingJob(job: PendingJob) {
  try { localStorage.setItem(KEY, JSON.stringify({ ...job, startedAt: Date.now() })); } catch { /* ignore */ }
}
export function loadPendingJob(): PendingJob | null {
  try { const raw = localStorage.getItem(KEY); return raw ? (JSON.parse(raw) as PendingJob) : null; } catch { return null; }
}
export function clearPendingJob() {
  try { localStorage.removeItem(KEY); } catch { /* ignore */ }
}
