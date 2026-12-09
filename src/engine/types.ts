/** Engine score, ALWAYS from White's point of view. Exactly one of cp / mate is non-null. */
export interface EngineScore {
  cp: number | null;
  /** Moves to mate: positive = White mates, negative = Black mates, 0 = already checkmated (see `mated`). */
  mate: number | null;
  /** Only when mate === 0: which side is checkmated (the sign of 0 cannot carry it). */
  mated?: 'white' | 'black';
}

export interface EngineLine {
  /** 1-based MultiPV rank. */
  rank: number;
  uci: string[];
  score: EngineScore;
  depth: number;
}

export interface PositionEval {
  fen: string;
  /** Depth actually reached for the reported lines. */
  depth: number;
  /** Depth that was requested. */
  targetDepth: number;
  lines: EngineLine[];
  nodes: number;
  engine: string;
  /** Searched in the verification pass. */
  verified: boolean;
  /** Position is terminal (mate/stalemate) and was scored by the rules, not the engine. */
  terminal: 'checkmate' | 'stalemate' | null;
}

export interface AnalyseOptions {
  depth: number;
  multiPv: number;
  /** Hard time cap in milliseconds. */
  movetimeMs: number;
}

/** Minimal UCI transport: a Web Worker in the browser, the npm engine in Node tests. */
export interface UciTransport {
  send(cmd: string): void;
  onLine(cb: (line: string) => void): void;
  terminate(): void;
}

export const ENGINE_ID = 'Stockfish 19 lite single (stockfish.js 19.0.1)';
