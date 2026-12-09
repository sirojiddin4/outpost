import type { EngineScore } from './types';

export interface InfoLine {
  depth: number;
  multipv: number;
  /** Score from the SIDE TO MOVE's point of view, as UCI reports it. */
  score: EngineScore;
  bound: 'lower' | 'upper' | null;
  nodes: number;
  pv: string[];
}

/** Parses a UCI "info" line with a score and pv. Returns null for any other line. */
export function parseInfo(line: string): InfoLine | null {
  if (!line.startsWith('info ') || !line.includes(' pv ') || !line.includes(' score ')) return null;
  const tok = line.split(/\s+/);
  let depth = 0, multipv = 1, nodes = 0;
  let score: EngineScore | null = null;
  let bound: InfoLine['bound'] = null;
  let pv: string[] = [];
  for (let i = 1; i < tok.length; i++) {
    const t = tok[i];
    if (t === 'depth') depth = Number(tok[++i]);
    else if (t === 'multipv') multipv = Number(tok[++i]);
    else if (t === 'nodes') nodes = Number(tok[++i]);
    else if (t === 'score') {
      const kind = tok[++i];
      const v = Number(tok[++i]);
      score = kind === 'mate' ? { cp: null, mate: v } : { cp: v, mate: null };
      if (tok[i + 1] === 'lowerbound') { bound = 'lower'; i++; }
      else if (tok[i + 1] === 'upperbound') { bound = 'upper'; i++; }
    } else if (t === 'pv') { pv = tok.slice(i + 1).filter(Boolean); break; }
  }
  if (!score || !pv.length || !Number.isFinite(depth)) return null;
  return { depth, multipv, score, bound, nodes, pv };
}

/** Converts a side-to-move score to White's point of view. */
export function toWhitePov(score: EngineScore, sideToMove: 'w' | 'b'): EngineScore {
  if (score.mate === 0) return { cp: null, mate: 0, mated: sideToMove === 'w' ? 'white' : 'black' };
  if (sideToMove === 'w') return { ...score };
  return { cp: score.cp == null ? null : -score.cp, mate: score.mate == null ? null : -score.mate };
}

export function parseBestmove(line: string): string | null {
  const m = /^bestmove\s+(\S+)/.exec(line);
  return m ? m[1]! : null;
}
